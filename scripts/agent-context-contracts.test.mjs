import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import test from 'node:test';
import { contextCategories, validateContextContract } from './agent-context-contracts.mjs';

const fixture = () => ({
  schemaVersion: 1,
  categories: [...contextCategories],
  rootInstructionBudgetBytes: 2400,
  entryPointBudgetBytes: { 'WEBCHAT.md': 2000 },
  contracts: [
    {
      id: 'save',
      source: 'observed lost reply',
      invariant: 'A committed request is not applied twice.',
      checks: ['tests/save.test.ts'],
    },
  ],
  provisional: [
    {
      id: 'cause',
      required: false,
      status: 'untested',
      question: 'Does rendering latency cause loss?',
      nextEvidence: 'Hold event order fixed while varying rendering cost.',
    },
  ],
  manualClassification: { 'AGENTS.md': ['irreducible-judgment'] },
});
test('structured requirements and provisional explanations occupy separate validated namespaces', () => {
  assert.equal(validateContextContract(fixture(), os.tmpdir()).schemaVersion, 1);
  for (const alter of [
    (x) => {
      x.provisional[0].required = true;
    },
    (x) => {
      x.provisional[0].id = 'save';
    },
    (x) => {
      x.provisional[0].nextEvidence = '';
    },
    (x) => {
      x.categories[0] = 'irreducible-judgment';
    },
  ]) {
    const value = fixture();
    alter(value);
    assert.throws(() => validateContextContract(value, os.tmpdir()));
  }
});
test('prose/check strings and invalid path or budget shapes cannot masquerade as executable gates', () => {
  for (const alter of [
    (x) => {
      x.contracts[0].checks = 'tests/save.test.ts';
    },
    (x) => {
      x.contracts[0].checks = ['docs/rules.md'];
    },
    (x) => {
      x.contracts[0].checks = ['../outside.ts'];
    },
    (x) => {
      x.entryPointBudgetBytes['WEBCHAT.md'] = '2000';
    },
    (x) => {
      x.manualClassification['AGENTS.md'] = [];
    },
  ]) {
    const value = fixture();
    alter(value);
    assert.throws(() => validateContextContract(value, os.tmpdir()));
  }
});

test('runtime guides and embedded instruction sources remain explicit mixed-byte inventory entries', async () => {
  const contract = JSON.parse(
    await fs.readFile(new URL('../docs/engineering-contracts.json', import.meta.url), 'utf8'),
  );
  const sources = [
    'editorial-guide.generated.json',
    'editorial-standard.json',
    'project-initialize.cjs',
    'agent-guide.ts',
    'mcp.ts',
  ];
  for (const name of sources) {
    const relative = 'packages/core/src/pptd/' + name;
    assert.ok(
      contract.manualClassification[relative],
      'Missing agent-facing runtime source: ' + relative,
    );
    assert.equal(typeof contract.mixedSourceContext[relative], 'string');
    assert.ok((await fs.stat(new URL('../' + relative, import.meta.url))).isFile());
  }
  const missing = structuredClone(contract);
  delete missing.manualClassification['packages/core/src/pptd/mcp.ts'];
  assert.throws(() => validateContextContract(missing, os.tmpdir()), /explicitly indexed/);
  const ambiguous = structuredClone(contract);
  ambiguous.mixedSourceContext['packages/core/src/pptd/mcp.ts'] = '';
  assert.throws(() => validateContextContract(ambiguous, os.tmpdir()), /byte scope/);
});
