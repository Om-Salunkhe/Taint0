// The insurer's Claude tool loop. Claude may call the agent's read-only tools, then answers with one JSON object (fee
// or refusal, largest share, reason). Hard limits: a deadline (the quote window), a cap on tool rounds (the last round
// allows no tools), and code checks on the answer afterwards. Claude never signs or moves money.

import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import type { Trace } from './trace.js';

export interface ToolSpec {
  name: string;
  description: string;
  run: () => Promise<unknown> | unknown;
}

/**
 * The answer format, sent as structured output: a menu of cover levels, or a refusal. Numeric and length limits are
 * checked in code (see `Answer`), since structured output doesn't enforce them.
 */
export const answerSchema = (coverTiers: number[]) => ({
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['quote', 'refuse'] },
    offers: {
      type: 'array',
      description: 'One entry per cover level you offer; only levels listed in the request. Empty when refusing.',
      items: {
        type: 'object',
        properties: {
          coverPct: { type: 'integer', enum: coverTiers, description: 'Cover as percent of the trade amount.' },
          feeBps: { type: 'integer', description: 'Fee in basis points of the trade amount (100 = 1%), inside this level\'s band.' },
          maxSharePct: { type: 'integer', description: "Largest share of this level's cover you take, 1-100." },
        },
        required: ['coverPct', 'feeBps', 'maxSharePct'],
        additionalProperties: false,
      },
    },
    reason: { type: 'string', description: 'One plain sentence, at most 80 characters, naming the facts that decided it.' },
  },
  required: ['decision', 'offers', 'reason'],
  additionalProperties: false,
});

export const Answer = z.object({
  decision: z.enum(['quote', 'refuse']),
  offers: z.array(z.object({ coverPct: z.number().int().positive(), feeBps: z.number().int().min(0), maxSharePct: z.number().int().min(0).max(100) })).max(5),
  reason: z.string().trim().min(1),
});
export type Answer = z.infer<typeof Answer>;

export type ModelResult = { ok: true; answer: Answer } | { ok: false; reason: string };

/** Parses the final text into an Answer. A quote needs at least one offer with a fee and a share. */
export function parseAnswer(text: string): ModelResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'answer was not JSON' };
  }
  const a = Answer.safeParse(json);
  if (!a.success) return { ok: false, reason: 'answer had the wrong shape' };
  if (a.data.decision === 'quote') {
    const usable = a.data.offers.filter((o) => o.feeBps > 0 && o.maxSharePct > 0);
    if (!usable.length) return { ok: false, reason: 'quote without a usable offer' };
    return { ok: true, answer: { ...a.data, offers: usable } };
  }
  return { ok: true, answer: { ...a.data, offers: [] } };
}

const noInput = { type: 'object' as const, properties: {}, required: [], additionalProperties: false };

export async function askModel(o: {
  client: Anthropic;
  model: string;
  system: string;
  tools: ToolSpec[];
  user: string;
  /** Epoch ms by which an answer must exist. */
  deadline: number;
  maxRounds: number;
  trace: Trace;
  /** Cover levels the answer may name. */
  coverTiers: number[];
}): Promise<ModelResult> {
  const schema = answerSchema(o.coverTiers);
  const tools: Anthropic.Tool[] = o.tools.map((t) => ({ name: t.name, description: t.description, input_schema: noInput, strict: true }));
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: o.user }];

  for (let round = 0; round <= o.maxRounds; round++) {
    const remaining = o.deadline - Date.now();
    if (remaining < 1500) return { ok: false, reason: 'out of time' };
    const lastRound = round === o.maxRounds;
    let res: Anthropic.Message;
    try {
      res = await o.client.messages.create(
        {
          model: o.model,
          max_tokens: 2048,
          // Stable per agent, so the tools + system prefix is cached across trades.
          system: [{ type: 'text', text: o.system, cache_control: { type: 'ephemeral' } }],
          ...(tools.length ? { tools, tool_choice: lastRound ? { type: 'none' as const } : { type: 'auto' as const } } : {}),
          messages,
          output_config: { effort: 'low', format: { type: 'json_schema', schema } },
        },
        { signal: AbortSignal.timeout(remaining), maxRetries: 1 },
      );
    } catch (err) {
      if (err instanceof Anthropic.APIUserAbortError || (err as Error).name === 'TimeoutError' || (err as Error).name === 'AbortError') {
        return { ok: false, reason: 'out of time' };
      }
      if (err instanceof Anthropic.AuthenticationError) return { ok: false, reason: 'model credentials missing or invalid' };
      if (err instanceof Anthropic.RateLimitError) return { ok: false, reason: 'model rate limited' };
      if (err instanceof Anthropic.APIError) return { ok: false, reason: `model API error ${err.status ?? ''}`.trim() };
      return { ok: false, reason: `model call failed: ${(err as Error).message}` };
    }

    o.trace.add('model', {
      round,
      stop: res.stop_reason,
      inputTokens: res.usage.input_tokens,
      outputTokens: res.usage.output_tokens,
      cacheRead: res.usage.cache_read_input_tokens ?? 0,
    });
    if (res.stop_reason === 'refusal') return { ok: false, reason: 'model declined to answer' };
    if (res.stop_reason === 'max_tokens') return { ok: false, reason: 'model answer cut off' };

    const calls = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    if (res.stop_reason === 'tool_use' && calls.length) {
      messages.push({ role: 'assistant', content: res.content });
      // All results go back in one user message, in the order called.
      const results: Anthropic.ToolResultBlockParam[] = await Promise.all(
        calls.map(async (c) => {
          const spec = o.tools.find((t) => t.name === c.name);
          if (!spec) return { type: 'tool_result' as const, tool_use_id: c.id, is_error: true, content: `Unknown tool ${c.name}` };
          try {
            const out = await spec.run();
            o.trace.add(`tool ${c.name}`, out);
            return { type: 'tool_result' as const, tool_use_id: c.id, content: JSON.stringify(out, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)) };
          } catch (err) {
            o.trace.add(`tool ${c.name} failed`, (err as Error).message);
            return { type: 'tool_result' as const, tool_use_id: c.id, is_error: true, content: (err as Error).message };
          }
        }),
      );
      messages.push({ role: 'user', content: results });
      continue;
    }

    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('')
      .trim();
    return parseAnswer(text);
  }
  return { ok: false, reason: 'no answer within the tool rounds' };
}
