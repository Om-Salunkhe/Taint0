// The insurer's model tool loop (OpenAI Responses API). The model may call the agent's read-only tools, then answers with one JSON object (fee
// or refusal, largest share, reason). Hard limits: a deadline (the quote window), a cap on tool rounds (the last round
// allows no tools), and code checks on the answer afterwards. The model never signs or moves money.

import OpenAI from 'openai';
import { toResponseInputItems } from 'openai/lib/responses/ResponseInputItems';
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

const textOf = (res: OpenAI.Responses.Response) => {
  const parts = res.output.flatMap((i) => (i.type === 'message' ? i.content : []));
  return {
    refused: parts.some((p) => p.type === 'refusal'),
    text: parts.map((p) => (p.type === 'output_text' ? p.text : '')).join('').trim(),
  };
};

export async function askModel(o: {
  client: OpenAI;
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
  const tools: OpenAI.Responses.FunctionTool[] = o.tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: noInput, strict: true }));
  const input: OpenAI.Responses.ResponseInput = [{ role: 'user', content: o.user }];

  for (let round = 0; round <= o.maxRounds; round++) {
    const remaining = o.deadline - Date.now();
    if (remaining < 1500) return { ok: false, reason: 'out of time' };
    const lastRound = round === o.maxRounds;
    let res: OpenAI.Responses.Response;
    try {
      res = await o.client.responses.create(
        {
          model: o.model,
          // Stable per agent, so the instructions + tools prefix is cached across trades.
          instructions: o.system,
          input,
          ...(tools.length ? { tools, tool_choice: lastRound ? ('none' as const) : ('auto' as const) } : {}),
          reasoning: { effort: 'low' },
          text: { format: { type: 'json_schema', name: 'quote_answer', strict: true, schema } },
          max_output_tokens: 4096,
          // Nothing is kept on OpenAI's side; the reasoning comes back encrypted so the next round can send it.
          store: false,
          include: ['reasoning.encrypted_content'],
        },
        { signal: AbortSignal.timeout(remaining), maxRetries: 1 },
      );
    } catch (err) {
      if (err instanceof OpenAI.APIUserAbortError || (err as Error).name === 'TimeoutError' || (err as Error).name === 'AbortError') {
        return { ok: false, reason: 'out of time' };
      }
      if (err instanceof OpenAI.AuthenticationError) return { ok: false, reason: 'model credentials missing or invalid' };
      if (err instanceof OpenAI.RateLimitError) return { ok: false, reason: 'model rate limited' };
      if (err instanceof OpenAI.APIError) return { ok: false, reason: `model API error ${err.status ?? ''}`.trim() };
      return { ok: false, reason: `model call failed: ${(err as Error).message}` };
    }

    o.trace.add('model', {
      round,
      status: res.status,
      inputTokens: res.usage?.input_tokens ?? 0,
      outputTokens: res.usage?.output_tokens ?? 0,
      cacheRead: res.usage?.input_tokens_details?.cached_tokens ?? 0,
    });
    if (res.status === 'incomplete') return { ok: false, reason: 'model answer cut off' };
    if (res.status !== 'completed') return { ok: false, reason: `model response ${res.status}` };
    const { refused, text } = textOf(res);
    if (refused) return { ok: false, reason: 'model declined to answer' };

    const calls = res.output.filter((i): i is OpenAI.Responses.ResponseFunctionToolCall => i.type === 'function_call');
    if (calls.length && !lastRound) {
      input.push(...toResponseInputItems(res.output));
      // Every call gets its result, in the order called.
      const results = await Promise.all(
        calls.map(async (c) => {
          const result = (output: string) => ({ type: 'function_call_output' as const, call_id: c.call_id, output });
          const spec = o.tools.find((t) => t.name === c.name);
          if (!spec) return result(JSON.stringify({ error: `Unknown tool ${c.name}` }));
          try {
            const out = await spec.run();
            o.trace.add(`tool ${c.name}`, out);
            return result(JSON.stringify(out, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
          } catch (err) {
            o.trace.add(`tool ${c.name} failed`, (err as Error).message);
            return result(JSON.stringify({ error: (err as Error).message }));
          }
        }),
      );
      input.push(...results);
      continue;
    }

    return parseAnswer(text);
  }
  return { ok: false, reason: 'no answer within the tool rounds' };
}
