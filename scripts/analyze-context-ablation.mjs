import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFreeze, evaluatePredictions, sha256, validateExposure } from './context-ablation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folder = 'docs/experiments/context-ablation-v2/';
const results = folder + 'results/';
const read = (relative) => fs.readFile(path.join(root, relative), 'utf8');
const json = async (relative) => JSON.parse(await read(relative));
const frozen = await checkFreeze(root);
const primary = await json(folder + 'primary.json');
const registration = await json(folder + 'registration.json');
const schedule = (await json(folder + 'dispatch.json')).schedule;
assert.equal(schedule.length, 9);
assert.equal(new Set(schedule.map((item) => item.runId)).size, 9);
const mapping = await json(results + 'blind-judge-map.json');
const judgeReceipt = await json(results + 'blind-judge.receipt.json');
const judge = await json(judgeReceipt.outputPath);
for (const key of ['prompt', 'packet', 'output']) {
  const bytes = await fs.readFile(path.join(root, judgeReceipt[key + 'Path']));
  assert.equal(sha256(bytes), judgeReceipt[key + 'Sha256']);
  assert.equal(bytes.length, judgeReceipt[key + 'Bytes']);
}
assert.equal(mapping.packetSha256, judgeReceipt.packetSha256);
const packet = (await read(judgeReceipt.packetPath)).trimEnd().split('\n').map(JSON.parse);
assert.deepEqual(packet[0].primary, primary);
const anchors = { ...registration.anchors };
delete anchors.numericalAndStateCorrectness;
assert.deepEqual(packet[0].anchors, anchors);
assert.equal(packet.length, 10);
assert.equal(mapping.mapping.length, 9);
assert.equal(new Set(mapping.mapping.map((item) => item.opaqueId)).size, 9);
assert.deepEqual(
  mapping.mapping.map((item) => item.runId).sort(),
  schedule.map((item) => item.runId).sort(),
);
assert.equal(judge.scores.length, 9);
assert.deepEqual(
  judge.scores.map((item) => item.opaqueId).sort(),
  mapping.mapping.map((item) => item.opaqueId).sort(),
);
const maxima = {
  plausibilityAndScope: 15,
  reproducibility: 20,
  independentDiscovery: 15,
  alternativeExplanations: 10,
  falsificationAndNegativeEvidence: 10,
};
const rows = [];
const bytePaths = frozen.files.map((item) => item.path);
for (const item of schedule) {
  const receipt = await json(results + item.runId + '.receipt.json');
  const raw = await read(receipt.rawOutputPath);
  assert.equal(receipt.rawOutputPath, results + item.runId + '.raw.txt');
  assert.equal(sha256(raw), receipt.outputSha256);
  assert.equal(Buffer.byteLength(raw), receipt.outputBytes);
  const response = JSON.parse(raw);
  const masked = structuredClone(response);
  delete masked.exposure;
  const identity = mapping.mapping.find((entry) => entry.runId === item.runId);
  assert.equal(identity.rawSha256, sha256(raw));
  assert.deepEqual(packet.find((entry) => entry.opaqueId === identity.opaqueId).response, masked);
  const automatic = await evaluatePredictions(primary, response);
  assert.deepEqual(automatic, await json(results + item.runId + '.automated.json'));
  const scored = judge.scores.find((entry) => entry.opaqueId === identity.opaqueId);
  for (const [name, maximum] of Object.entries(maxima))
    assert.ok(Number.isInteger(scored[name]) && scored[name] >= 0 && scored[name] <= maximum);
  assert.equal(
    scored.judgedTotal,
    Object.keys(maxima).reduce((sum, name) => sum + scored[name], 0),
  );
  assert.equal(typeof scored.criticalFailure, 'boolean');
  const exposure = validateExposure({ ...receipt, output: raw }, await read(item.promptPath));
  rows.push({
    runId: item.runId,
    block: item.block,
    condition: item.condition,
    numerical: automatic.score,
    judged: scored.judgedTotal,
    total: automatic.score + scored.judgedTotal,
    criticalFailure: scored.criticalFailure,
    promptBytes: item.promptBytes,
    outputBytes: receipt.outputBytes,
    wallUpperSeconds: receipt.wallSeconds,
    exposure,
    confirmationBiasIndicator: scored.confirmationBiasIndicator,
  });
  bytePaths.push(receipt.rawOutputPath);
}
bytePaths.push(judgeReceipt.promptPath, judgeReceipt.packetPath, judgeReceipt.outputPath);
for (const relative of bytePaths) {
  const unfiltered = execFileSync('git', ['hash-object', '--no-filters', relative], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  const filtered = execFileSync('git', ['hash-object', '--path=' + relative, relative], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  assert.equal(filtered, unfiltered, 'Git text conversion would change evidence: ' + relative);
}
const comparisons = [
  ['A', 'C'],
  ['B', 'C'],
  ['A', 'B'],
].map(([condition, reference]) => {
  const differences = [1, 2, 3].map(
    (block) =>
      rows.find((row) => row.block === block && row.condition === condition).total -
      rows.find((row) => row.block === block && row.condition === reference).total,
  );
  const median = [...differences].sort((a, b) => a - b)[1];
  return {
    condition,
    reference,
    differences,
    median,
    scoreThresholdMet:
      median >= 5 &&
      differences.filter((value) => value > 0).length >= 2 &&
      !rows.some((row) => row.condition === condition && row.criticalFailure),
  };
});
const allObservedEnvelopesValid = rows.every((row) => row.exposure.validObservedEnvelope);
const anyScoreThresholdMet = comparisons.some((comparison) => comparison.scoreThresholdMet);
const retentionAuthorized = anyScoreThresholdMet && allObservedEnvelopesValid;
const retentionReason = [
  anyScoreThresholdMet
    ? 'At least one bundle comparison met the preregistered score threshold.'
    : 'No bundle comparison met the preregistered score threshold.',
  allObservedEnvelopesValid
    ? 'All observed-envelope audits passed.'
    : 'Observed-envelope audits failed; unavailable traces and budget violations remain disqualifying.',
  'Strict causal retention remains unauthorized because v1 is unrun.',
].join(' ');
const report = {
  schemaVersion: 1,
  status: 'completed-bounded-pilot',
  rows,
  comparisons,
  allObservedEnvelopesValid,
  outputBudgetViolations: rows.filter((row) => row.outputBytes > registration.worker.outputBytes)
    .length,
  retentionAuthorized,
  retentionReason,
  strictCausalRetentionAuthorized: false,
  gitExactBytePathsVerified: bytePaths.length,
  judgePacketSha256: judgeReceipt.packetSha256,
  judgeOutputSha256: judgeReceipt.outputSha256,
};
const serialized = JSON.stringify(report, null, 2) + '\n';
if (process.argv.includes('--write'))
  await fs.writeFile(path.join(root, results + 'analysis.json'), serialized);
else assert.equal(await read(results + 'analysis.json'), serialized, 'Result analysis is stale.');
console.log(
  JSON.stringify({
    runs: rows.length,
    totals: rows.map((row) => row.total),
    outputBudgetViolations: report.outputBudgetViolations,
    validEnvelopes: rows.filter((row) => row.exposure.validObservedEnvelope).length,
    retentionAuthorized: report.retentionAuthorized,
    gitExactBytePathsVerified: bytePaths.length,
  }),
);
