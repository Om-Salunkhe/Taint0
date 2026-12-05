// The Claude tool loop's limits: last round allows no tools, the deadline is respected, tool errors go back as errors.
import assert from 'node:assert/strict';
import type Anthropic from '@anthropic-ai/sdk';
import { askModel } from '../src/model.js';
import { Trace } from '../src/trace.js';
import { fakeAnthropic, finalAnswer, toolUse } from './helpers.js';

const answer = { decision: 'quote', offers: [{ coverPct: 100, feeBps: 40, maxSharePct: 100 }], reason: 'ok' };
const tools = [
  { name: 'get_pool_state', description: 'pool', run: () => ({ poolUsePct: 20 }) },
  { name: 'broken', description: 'fails', run: () => {
    throw new Error('mirror node down');
  } },
];

// maxRounds 1: round 0 may call tools, round 1 must answer (tool_choice none).
const f1 = fakeAnthropic([toolUse('get_pool_state'), finalAnswer(answer)]);
const r1 = await askModel({ client: f1.client as unknown as Anthropic, model: 'm', system: 's', tools, user: '{}', deadline: Date.now() + 10_000, maxRounds: 1, trace: new Trace('t', 'x'), coverTiers: [80, 100, 150] });
assert.deepEqual(r1, { ok: true, answer });
assert.equal((f1.requests[0].tool_choice as { type: string }).type, 'auto');
assert.equal((f1.requests[1].tool_choice as { type: string }).type, 'none');
const toolResults = (f1.requests[1].messages as { role: string; content: unknown }[]).at(-1)!.content as { type: string; content: string }[];
assert.equal(toolResults[0].type, 'tool_result');
assert.deepEqual(JSON.parse(toolResults[0].content), { poolUsePct: 20 });

// A failing tool goes back to Claude as an error result, not a crash.
const f2 = fakeAnthropic([toolUse('broken'), finalAnswer(answer)]);
const r2 = await askModel({ client: f2.client as unknown as Anthropic, model: 'm', system: 's', tools, user: '{}', deadline: Date.now() + 10_000, maxRounds: 3, trace: new Trace('t', 'x'), coverTiers: [80, 100, 150] });
assert.equal(r2.ok, true);
const errResult = ((f2.requests[1].messages as { content: unknown }[]).at(-1)!.content as { is_error?: boolean; content: string }[])[0];
assert.equal(errResult.is_error, true);
assert.match(errResult.content, /mirror node down/);

// Out of time: no call at all.
const f3 = fakeAnthropic([finalAnswer(answer)]);
const r3 = await askModel({ client: f3.client as unknown as Anthropic, model: 'm', system: 's', tools, user: '{}', deadline: Date.now() + 500, maxRounds: 3, trace: new Trace('t', 'x'), coverTiers: [80, 100, 150] });
assert.deepEqual(r3, { ok: false, reason: 'out of time' });
assert.equal(f3.requests.length, 0);

// A refusal, a cut-off answer, and a malformed answer are all "no quote".
for (const [res, reason] of [
  [{ stop_reason: 'refusal', content: [], usage: { input_tokens: 1, output_tokens: 1 } }, 'model declined to answer'],
  [{ stop_reason: 'max_tokens', content: [], usage: { input_tokens: 1, output_tokens: 1 } }, 'model answer cut off'],
  [{ stop_reason: 'end_turn', content: [{ type: 'text', text: 'I think 0.4%' }], usage: { input_tokens: 1, output_tokens: 1 } }, 'answer was not JSON'],
] as const) {
  const f = fakeAnthropic([res]);
  const r = await askModel({ client: f.client as unknown as Anthropic, model: 'm', system: 's', tools, user: '{}', deadline: Date.now() + 10_000, maxRounds: 2, trace: new Trace('t', 'x'), coverTiers: [80, 100, 150] });
  assert.deepEqual(r, { ok: false, reason });
}

console.log('model loop: all checks passed');
