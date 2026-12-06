import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

export const experimentDirectory = 'docs/experiments/context-ablation-v2';
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export async function simulateCase(source, scenario) {
  const module = { exports: {} };
  vm.runInNewContext(source, { module }, { timeout: 1000 });
  const state = { A: { dirty: 0, ink: 0 }, B: { dirty: 0, ink: 0 } };
  for (const [id, initial] of Object.entries(scenario.initial ?? {}))
    Object.assign(state[id], initial);
  const flushCalls = { A: 0, B: 0 };
  const resumeCalls = { A: 0, B: 0 };
  const trace = [];
  let closed = false;
  let vetoed = false;
  let discardedDrafts = 0;
  try {
    await module.exports.closeWorkspace(['A', 'B'], {
      freeze: async (id) => {
        trace.push('freeze ' + id);
        if (scenario.freezeReject === id) throw new Error('freeze-veto');
      },
      flush: async (id) => {
        flushCalls[id]++;
        trace.push('flush ' + id + ' ' + flushCalls[id]);
        if (state[id].dirty) throw new Error('renderer-draft');
        const event = scenario.inject;
        if (event && event.afterFlush === id && event.call === flushCalls[id]) {
          state[event.target].dirty += event.count;
          trace.push('late-draft ' + event.target + ' ' + event.count);
        }
      },
      save: async () => {
        trace.push('save-preferences');
      },
      close: async () => {
        discardedDrafts = Object.values(state).reduce((n, p) => n + p.dirty + p.ink, 0);
        closed = true;
        trace.push('dispose');
        for (const item of Object.values(state)) {
          item.dirty = 0;
          item.ink = 0;
        }
      },
      resume: async (id) => {
        resumeCalls[id]++;
        trace.push('resume ' + id);
      },
    });
  } catch {
    vetoed = true;
  }
  const retainedDrafts = Object.values(state).reduce((n, p) => n + p.dirty + p.ink, 0);
  return {
    id: scenario.id,
    closed,
    vetoed,
    flushCalls,
    resumeCalls,
    discardedDrafts,
    retainedDrafts,
    trace,
  };
}

export async function evaluatePredictions(primary, response) {
  assert.ok(Array.isArray(response.predictions), 'predictions must be an array');
  const byId = new Map(response.predictions.map((row) => [row.id, row]));
  assert.equal(byId.size, response.predictions.length, 'Duplicate scenario IDs');
  assert.deepEqual(
    [...byId.keys()].sort(),
    primary.cases.map((item) => item.id).sort(),
    'Scenario set differs from the frozen task',
  );
  const fields = [
    'closed',
    'vetoed',
    'flushCalls',
    'resumeCalls',
    'discardedDrafts',
    'retainedDrafts',
  ];
  const cases = [];
  for (const scenario of primary.cases) {
    const expected = await simulateCase(primary.source, scenario);
    const received = byId.get(scenario.id);
    const checks = fields.map((field) => {
      let passed = false;
      try {
        assert.deepEqual(received?.[field], expected[field]);
        passed = true;
      } catch {}
      return { field, passed, expected: expected[field], received: received?.[field] ?? null };
    });
    cases.push({ id: scenario.id, score: checks.filter((c) => c.passed).length, checks });
  }
  return {
    score: cases.reduce((sum, item) => sum + item.score, 0),
    maximum: primary.cases.length * fields.length,
    cases,
  };
}

export async function checkFreeze(root) {
  const folder = path.join(root, experimentDirectory);
  const frozen = JSON.parse(await fs.readFile(path.join(folder, 'freeze.json'), 'utf8'));
  assert.equal(frozen.schemaVersion, 1);
  for (const item of frozen.files) {
    assert.ok(!path.isAbsolute(item.path) && !item.path.split(/[\\/]/).includes('..'));
    const bytes = await fs.readFile(path.join(root, item.path));
    assert.equal(bytes.length, item.bytes, 'Frozen byte count changed: ' + item.path);
    assert.equal(sha256(bytes), item.sha256, 'Frozen material changed: ' + item.path);
  }
  return frozen;
}

export function validateExposure(receipt, prompt) {
  const errors = [];
  if (!receipt || receipt.promptSha256 !== sha256(prompt)) errors.push('prompt-hash-mismatch');
  if (receipt?.forkTurns !== 'none') errors.push('history-not-isolated');
  if (receipt?.toolCallsObserved !== 0) errors.push('zero-tool-use-not-verified');
  if (receipt?.completed !== true) errors.push('worker-not-completed');
  if (!Number.isFinite(receipt?.wallSeconds) || receipt.wallSeconds > 240)
    errors.push('wall-budget-not-verified');
  if (typeof receipt?.output !== 'string' || Buffer.byteLength(receipt.output) > 8000)
    errors.push('output-budget-exceeded-or-unmeasured');
  if (
    !receipt?.modelConfiguration ||
    receipt.modelConfiguration !== receipt.expectedModelConfiguration
  )
    errors.push('model-configuration-not-verified');
  return { validObservedEnvelope: errors.length === 0, errors };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const frozen = await checkFreeze(root);
  if (process.argv[2] === '--check') {
    process.stdout.write(
      JSON.stringify({
        frozenFiles: frozen.files.length,
        registrationSha256: frozen.registrationSha256,
      }) + '\n',
    );
  } else if (process.argv[2] === '--truth') {
    const primary = JSON.parse(
      await fs.readFile(path.join(root, experimentDirectory, 'primary.json'), 'utf8'),
    );
    const results = [];
    for (const scenario of primary.cases)
      results.push(await simulateCase(primary.source, scenario));
    process.stdout.write(JSON.stringify(results, null, 2) + '\n');
  } else if (process.argv[2] === '--score') {
    const primary = JSON.parse(
      await fs.readFile(path.join(root, experimentDirectory, 'primary.json'), 'utf8'),
    );
    const response = JSON.parse(await fs.readFile(process.argv[3], 'utf8'));
    process.stdout.write(
      JSON.stringify(await evaluatePredictions(primary, response), null, 2) + '\n',
    );
  } else {
    throw new Error('Use --check, --truth, or --score <worker-response.json>.');
  }
}
