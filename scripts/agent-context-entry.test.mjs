import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { indexedContextModes, readContextEntry } from './agent-context-entry.mjs';

test('Git symlink placeholders and native links have identical pointer bytes without reading their target', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-context-link-'));
  const git = (args, options = {}) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', ...options });
  try {
    git(['init', '--quiet']);
    git(['config', 'core.symlinks', 'false']);
    const target = Buffer.from('AGENTS.md');
    const source = Buffer.from('# Scientific evidence\r\nRetain the negative result.\r\n');
    await fs.writeFile(path.join(root, 'AGENTS.md'), source);
    await fs.writeFile(path.join(root, 'CLAUDE.md'), target);
    const objectId = git(['hash-object', '-w', '--stdin'], { input: target }).trim();
    git(['update-index', '--add', '--cacheinfo', '120000,' + objectId + ',CLAUDE.md']);

    const modes = indexedContextModes(root);
    assert.equal(modes.get('CLAUDE.md'), '120000');
    const placeholder = await readContextEntry(root, 'CLAUDE.md', modes.get('CLAUDE.md'));
    assert.deepEqual(placeholder, { type: 'symlink', target: 'AGENTS.md', bytes: target });
    const document = await readContextEntry(root, 'AGENTS.md', modes.get('AGENTS.md'));
    assert.deepEqual(document, { type: 'file', bytes: source });

    t.mock.method(fs, 'lstat', async () => ({ isSymbolicLink: () => true }));
    const readlink = t.mock.method(fs, 'readlink', async () => target);
    t.mock.method(fs, 'readFile', async () => {
      throw new Error('A symlink target must not be followed.');
    });
    const native = await readContextEntry(root, 'CLAUDE.md', modes.get('CLAUDE.md'));
    assert.deepEqual(native, placeholder);
    assert.equal(readlink.mock.callCount(), 1);
    assert.equal(
      createHash('sha256').update(native.bytes).digest('hex'),
      createHash('sha256').update(placeholder.bytes).digest('hex'),
    );
  } finally {
    t.mock.restoreAll();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('directory skill links are recorded as references even when the target is unavailable', async (t) => {
  const target = Buffer.from('../../shared/skills/authoring');
  t.mock.method(fs, 'lstat', async () => ({ isSymbolicLink: () => true }));
  t.mock.method(fs, 'readlink', async () => target);
  t.mock.method(fs, 'readFile', async () => {
    throw new Error('Do not traverse a linked skill directory.');
  });
  assert.deepEqual(await readContextEntry(os.tmpdir(), '.claude/skills/authoring', '120000'), {
    type: 'symlink',
    target: target.toString('utf8'),
    bytes: target,
  });
});

test('context source paths cannot escape the repository on either path convention', async () => {
  for (const relative of [
    '../private.md',
    '..\\private.md',
    '/private.md',
    'C:\\private.md',
    'C:private.md',
  ])
    await assert.rejects(
      readContextEntry(os.tmpdir(), relative),
      /Repository-relative context path required/,
    );
});
