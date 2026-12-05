// The model tool loop's limits: last round allows no tools, the deadline is respected, tool errors go back as errors.
import assert from 'node:assert/strict';
import type OpenAI from 'openai';
import { askModel } from '../src/model.js';
import { Trace } from '../src/trace.js';
import { fakeOpenAI, finalAnswer, textResponse, toolUse } from './helpers.js';

const answer = { decision: 'quote', offers: [{ coverPct: 100, feeBps: 40, maxSharePct: 100 }], reason: 'ok' };
const tools = [
  { name: 'get_pool_state', description: 'pool', run: () => ({ poolUsePct: 20 }) },
  { name: 'broken', description: 'fails', run: () => {
    throw new Error('mirror node down');
  } },
];

// maxRounds 1: round 0 may call tools, round 1 must answer (tool_choice none).
const f1 = fakeOpenAI([toolUse('get_pool_state'), finalAnswer(answer)]);
const r1 = await askModel({ client: f1.client as unknown as OpenAI, model: 'm', system: 's', tools, user: '{}', deadline: Date.now() + 10_000, maxRounds: 1, trace: new Trace('t', 'x'), coverTiers: [80, 100, 150] });
assert.deepEqual(r1, { ok: true, answer });
assert.equal(f1.requests[0].tool_choice, 'auto');
assert.equal(f1.requests[1].tool_choice, 'none');
type Item = { type?: string; call_id?: string; output: string };
const toolResult = (f1.requests[1].input as Item[]).at(-1)!;
assert.equal(toolResult.type, 'function_call_output');
assert.equal(toolResult.call_id, 'call_get_pool_state');
assert.deepEqual(JSON.parse(toolResult.output), { poolUsePct: 20 });
assert.ok((f1.requests[1].input as Item[]).some((i) => i.type === 'function_call'), "the model's call is sent back with its result");

// A failing tool goes back to the model as an error result, not a crash.
const f2 = fakeOpenAI([toolUse('broken'), finalAnswer(answer)]);
const r2 = await askModel({ client: f2.client as unknown as OpenAI, model: 'm', system: 's', tools, user: '{}', deadline: Date.now() + 10_000, maxRounds: 3, trace: new Trace('t', 'x'), coverTiers: [80, 100, 150] });
assert.equal(r2.ok, true);
assert.match((f2.requests[1].input as Item[]).at(-1)!.output, /"error":"mirror node down"/);

// Out of time: no call at all.
const f3 = fakeOpenAI([finalAnswer(answer)]);
const r3 = await askModel({ client: f3.client as unknown as OpenAI, model: 'm', system: 's', tools, user: '{}', deadline: Date.now() + 500, maxRounds: 3, trace: new Trace('t', 'x'), coverTiers: [80, 100, 150] });
assert.deepEqual(r3, { ok: false, reason: 'out of time' });
assert.equal(f3.requests.length, 0);

// A refusal, a cut-off answer, and a malformed answer are all "no quote".
for (const [res, reason] of [
  [{ status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] }, 'model declined to answer'],
  [{ status: 'incomplete', output: [] }, 'model answer cut off'],
  [{ status: 'failed', output: [] }, 'model response failed'],
  [textResponse('I think 0.4%'), 'answer was not JSON'],
] as const) {
  const f = fakeOpenAI([res]);
  const r = await askModel({ client: f.client as unknown as OpenAI, model: 'm', system: 's', tools, user: '{}', deadline: Date.now() + 10_000, maxRounds: 2, trace: new Trace('t', 'x'), coverTiers: [80, 100, 150] });
  assert.deepEqual(r, { ok: false, reason });
}

console.log('model loop: all checks passed');
