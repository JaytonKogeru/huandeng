import assert from 'node:assert/strict';
import { contextPath } from './agent-context-entry.mjs';

export const contextCategories = [
  'restates-code-or-configuration',
  'mechanically-enforceable',
  'evidence-rationale-history',
  'provisional-hypothesis',
  'irreducible-judgment',
];

export function validateContextContract(contract, root) {
  assert.equal(contract.schemaVersion, 1);
  assert.deepEqual(
    [...contract.categories].sort(),
    [...contextCategories].sort(),
    'Use all five distinct context classes.',
  );
  assert.ok(
    Number.isInteger(contract.rootInstructionBudgetBytes) &&
      contract.rootInstructionBudgetBytes > 0,
  );
  for (const [relative, budget] of Object.entries(contract.entryPointBudgetBytes ?? {})) {
    contextPath(root, relative);
    assert.ok(
      Number.isInteger(budget) && budget > 0,
      'Context budgets must be positive integer byte counts.',
    );
  }
  const ids = new Set();
  for (const item of contract.contracts) {
    assert.ok(
      typeof item.id === 'string' && item.id && !ids.has(item.id),
      'Contract IDs must be unique.',
    );
    ids.add(item.id);
    assert.ok(typeof item.invariant === 'string' && item.invariant.trim());
    assert.ok(typeof item.source === 'string' && item.source.trim());
    assert.ok(
      Array.isArray(item.checks) && item.checks.length,
      'Executable checks must be a nonempty array.',
    );
    assert.equal(
      new Set(item.checks).size,
      item.checks.length,
      'Duplicate executable check reference.',
    );
    for (const check of item.checks) {
      contextPath(root, check);
      assert.ok(
        /\.(?:[cm]?[jt]sx?|py|ps1|sh)$/.test(check),
        'A prose file is not executable validation.',
      );
    }
  }
  for (const item of contract.provisional) {
    assert.ok(
      typeof item.id === 'string' && item.id && !ids.has(item.id),
      'Provisional and required IDs must be disjoint.',
    );
    ids.add(item.id);
    assert.equal(item.required, false, 'An unverified explanation cannot be required.');
    assert.ok(['unmeasured', 'untested', 'provisional', 'refuted'].includes(item.status));
    assert.ok(typeof item.question === 'string' && item.question.trim());
    assert.ok(
      typeof item.nextEvidence === 'string' && item.nextEvidence.trim(),
      'A provisional claim needs a discriminating observation.',
    );
  }
  for (const [relative, categories] of Object.entries(contract.manualClassification)) {
    contextPath(root, relative);
    assert.ok(
      Array.isArray(categories) && categories.length,
      'Reviewed files need explicit classes.',
    );
    assert.equal(new Set(categories).size, categories.length);
    for (const category of categories)
      assert.ok(contextCategories.includes(category), 'Unknown context class.');
  }
  for (const [relative, scope] of Object.entries(contract.mixedSourceContext ?? {})) {
    contextPath(root, relative);
    assert.ok(
      contract.manualClassification[relative],
      'Mixed source context must be explicitly indexed.',
    );
    assert.ok(
      typeof scope === 'string' && scope.trim(),
      'Mixed source byte scope must be described.',
    );
  }
  return contract;
}
