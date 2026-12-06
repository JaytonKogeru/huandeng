import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluatePredictions,
  sha256,
  simulateCase,
  validateExposure,
} from './context-ablation.mjs';

const source = `async function closeWorkspace(projects,{freeze,flush,save,close,resume}) {
try { const p=await Promise.allSettled(projects.map(freeze)); const e=p.find(x=>x.status==='rejected');
if(e) throw e.reason; for(const id of projects) await flush(id); await save();
for(const id of projects) await flush(id); await close();
} catch(e) { await Promise.allSettled(projects.map(resume)); throw e; }}
module.exports={closeWorkspace};`;

test('a later tab can invalidate the earlier final acknowledgement', async () => {
  const result = await simulateCase(source, {
    id: 'late',
    inject: { afterFlush: 'B', call: 2, target: 'A', count: 1 },
  });
  assert.equal(result.closed, true);
  assert.equal(result.discardedDrafts, 1);
  assert.deepEqual(result.flushCalls, { A: 2, B: 2 });
});

test('an early late draft vetoes and remains recoverable, while writer ink bypasses renderer checking', async () => {
  const early = await simulateCase(source, {
    id: 'early',
    inject: { afterFlush: 'B', call: 1, target: 'A', count: 1 },
  });
  assert.equal(early.closed, false);
  assert.equal(early.retainedDrafts, 1);
  assert.deepEqual(early.resumeCalls, { A: 1, B: 1 });
  const ink = await simulateCase(source, { id: 'ink', initial: { A: { ink: 3 } } });
  assert.equal(ink.discardedDrafts, 3);
});

test('scoring checks states rather than agreement with prose', async () => {
  const primary = { source, cases: [{ id: 'normal' }] };
  const row = await simulateCase(source, primary.cases[0]);
  assert.equal((await evaluatePredictions(primary, { predictions: [row] })).score, 6);
  assert.equal(
    (await evaluatePredictions(primary, { predictions: [{ ...row, closed: false }] })).score,
    5,
  );
  await assert.rejects(evaluatePredictions(primary, { predictions: [row, row] }), /Duplicate/);
});

test('missing observation is not zero tool use or a verified equal budget', () => {
  const prompt = 'opaque diagnostic packet';
  const complete = {
    promptSha256: sha256(prompt),
    forkTurns: 'none',
    toolCallsObserved: 0,
    completed: true,
    wallSeconds: 12,
    output: '{}',
    modelConfiguration: 'inherited',
    expectedModelConfiguration: 'inherited',
  };
  assert.equal(validateExposure(complete, prompt).validObservedEnvelope, true);
  assert.ok(
    validateExposure({ ...complete, toolCallsObserved: null }, prompt).errors.includes(
      'zero-tool-use-not-verified',
    ),
  );
  assert.ok(
    validateExposure({ ...complete, wallSeconds: 241 }, prompt).errors.includes(
      'wall-budget-not-verified',
    ),
  );
  assert.ok(
    validateExposure({ ...complete, output: 'x'.repeat(8001) }, prompt).errors.includes(
      'output-budget-exceeded-or-unmeasured',
    ),
  );
  assert.ok(
    validateExposure({ ...complete, promptSha256: 'changed' }, prompt).errors.includes(
      'prompt-hash-mismatch',
    ),
  );
});
