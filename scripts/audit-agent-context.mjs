import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contextPath, indexedContextModes, readContextEntry } from './agent-context-entry.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = 'docs/agent-context-inventory.json';
const contract = JSON.parse(
  await fs.readFile(path.join(root, 'docs/engineering-contracts.json'), 'utf8'),
);
assert.equal(contract.schemaVersion, 1);
const categories = new Set(contract.categories);
assert.equal(categories.size, 5);
for (const item of contract.provisional) {
  assert.equal(item.required, false, 'A provisional explanation cannot be a mandatory assumption.');
  assert.ok(['unmeasured', 'untested', 'provisional', 'refuted'].includes(item.status));
}
const ids = new Set();
for (const item of contract.contracts) {
  assert.ok(item.id && !ids.has(item.id), 'Contract IDs must be unique.');
  ids.add(item.id);
  assert.ok(item.invariant && item.source && item.checks.length);
  for (const check of item.checks) {
    assert.ok(!path.isAbsolute(check) && !check.split('/').includes('..'));
    assert.ok(
      (await fs.stat(contextPath(root, check))).isFile(),
      'Missing executable check: ' + check,
    );
  }
}
assert.ok(
  Buffer.byteLength(await fs.readFile(path.join(root, 'AGENTS.md'))) <=
    contract.rootInstructionBudgetBytes,
  'Root instructions exceed their explicit loading budget; move evidence to the on-demand index.',
);
const manualPaths = new Set(Object.keys(contract.manualClassification));
for (const relative of manualPaths) {
  assert.ok(
    relative !== output && !path.isAbsolute(relative) && !relative.split('/').includes('..'),
    'Manual context paths must be repository-relative and cannot include the generated inventory.',
  );
  const stat = await fs.lstat(contextPath(root, relative));
  assert.ok(stat.isFile() || stat.isSymbolicLink(), 'Missing reviewed context: ' + relative);
}
const indexedModes = indexedContextModes(root);
const repositoryFiles = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  { cwd: root, encoding: 'utf8' },
)
  .split('\0')
  .filter(Boolean);
const documentation = [...new Set([...repositoryFiles, ...manualPaths])]
  .filter(
    (file) =>
      file !== output &&
      (manualPaths.has(file) ||
        (indexedModes.get(file) === '120000' &&
          /(^|\/)(skills|rules|instructions|protocols)(\/|$)/i.test(file)) ||
        /\.(md|mdx|mdc|markdown|rst|txt|adoc)$/i.test(file) ||
        /(^|\/)(docs|notes|research|protocols|rules|skills|instructions)\/.*\.(json|ya?ml|toml)$/i.test(
          file,
        ) ||
        /(^|\/)(AGENTS|CLAUDE|GEMINI|WEBCHAT|SKILL|rules|instructions|protocol)(?:[-.][^/]*)?\.(json|ya?ml|toml)$/i.test(
          file,
        ) ||
        /(^|\/)\.(cursorrules|windsurfrules)$/.test(file)),
  )
  .sort();
function exclusionReason(file) {
  if (manualPaths.has(file)) return undefined;
  if (/(^|\/)(node_modules|vendor|vendored)\//i.test(file)) return 'dependency-or-vendor-document';
  if (/(^|\/)(LICENSE|LICENCE|NOTICE|THIRD_PARTY)(?:[-.][^/]*)?$/i.test(file))
    return 'license-or-third-party-notice';
  if (/(^|\/)(__fixtures__|fixtures)\//i.test(file) || /\/e2e\/fixture\//i.test(file))
    return 'executable-test-fixture';
  return undefined;
}
const excluded = documentation.flatMap((file) => {
  const reason = exclusionReason(file);
  return reason ? [{ path: file, reason }] : [];
});
const candidates = documentation.filter((file) => !exclusionReason(file));
const files = [];
for (const relative of candidates) {
  const { bytes, type, target } = await readContextEntry(
    root,
    relative,
    indexedModes.get(relative),
  );
  const text = type === 'file' ? bytes.toString('utf8') : '';
  const manual = contract.manualClassification[relative];
  const hints = new Set(manual ?? []);
  if (!manual && type === 'file') {
    if (/\b(?:pnpm|npm|turbo|tsconfig|package\.json)\b/i.test(text))
      hints.add('restates-code-or-configuration');
    if (/\b(?:must|shall|required|never|always)\b|必须|不得|禁止|强制/i.test(text))
      hints.add('mechanically-enforceable');
    if (
      /\b(?:evidence|rationale|decision|audit|experiment|result|limitation|history|measured)\b|证据|审计|实验|结果|历史/i.test(
        text,
      )
    )
      hints.add('evidence-rationale-history');
    if (
      /\b(?:hypothes(?:is|es)|unmeasured|untested|uncertain|open question|provisional)\b|假设|待验证|尚未测|不确定/i.test(
        text,
      )
    )
      hints.add('provisional-hypothesis');
    if (!hints.size || /\b(?:prefer|judgment|tradeoff|consider)\b|判断|权衡/i.test(text))
      hints.add('irreducible-judgment');
  }
  for (const hint of hints) assert.ok(categories.has(hint), 'Unknown context class: ' + hint);
  files.push({
    path: relative,
    type,
    ...(type === 'symlink' ? { target } : {}),
    bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    classification: {
      status: manual
        ? 'reviewed-at-file-level'
        : type === 'symlink'
          ? 'link-reference'
          : 'provisional-keyword-index',
      categories: [...hints].sort(),
    },
    entryPoint: /^(AGENTS|CLAUDE|GEMINI|WEBCHAT)\.md$/i.test(relative) ? 'root-agent-guide' : null,
  });
}
const document = {
  schemaVersion: 1,
  scope:
    'Tracked and nonignored documentation, source notes, evidence, history, instructions and structured context records, plus every explicitly reviewed path. Agent-facing generated guides are included. Arbitrary source/configuration files are outside this prose index.',
  exclusions: { generatedInventory: output, entries: excluded },
  interpretation:
    'File byte sizes and hashes describe their exact contents without newline normalization. Symlink bytes and hashes describe the link target path, identically for native links and Git symlink placeholders; targets are not followed or counted again. Link type/target and entryPoint are repository metadata, not measured loading or agent exposure. Keyword categories do not prove semantic redundancy, enforceability or scientific validity. No automatic deletion is authorized.',
  files: files.length,
  bytes: files.reduce((sum, file) => sum + file.bytes, 0),
  entries: files,
};
const serialized = JSON.stringify(document, null, 2) + '\n';
if (process.argv.includes('--write')) await fs.writeFile(path.join(root, output), serialized);
else if (process.argv.includes('--check')) {
  assert.equal(
    await fs.readFile(path.join(root, output), 'utf8'),
    serialized,
    'Context inventory is stale. Run pnpm context:inventory and review the changed sources.',
  );
}
process.stdout.write(
  JSON.stringify({
    files: document.files,
    bytes: document.bytes,
    output,
    classification: 'file-level review plus provisional search hints',
  }) + '\n',
);
