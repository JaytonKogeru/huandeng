import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readPackageSource } from './package-source.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-package-source-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', root, ...args], {
      encoding: 'utf8',
      windowsHide: true,
    });
  git('init', '--quiet');
  await fs.writeFile(path.join(root, '.gitignore'), 'node_modules/\ndist/\n.verification/\n');
  await fs.writeFile(path.join(root, 'source.js'), 'export const version = 1;\n');
  git('add', '.');
  git(
    '-c',
    'user.name=Package Test',
    '-c',
    'user.email=package-test@localhost',
    '-c',
    'commit.gpgSign=false',
    'commit',
    '--quiet',
    '-m',
    'fixture',
  );
  return { root, git };
}

test('source fingerprint detects changed bytes while HEAD and dirty status stay identical', async (t) => {
  const { root } = await fixture(t);
  const file = path.join(root, 'source.js');
  await fs.writeFile(file, 'export const version = 2;\n');
  const before = await readPackageSource(root);
  const original = await fs.stat(file);
  await fs.writeFile(file, 'export const version = 3;\n');
  await fs.utimes(file, original.atime, original.mtime);
  const after = await readPackageSource(root);
  assert.equal(after.revision, before.revision);
  assert.equal(after.changes, before.changes);
  assert.equal(after.fileCount, before.fileCount);
  assert.notEqual(after.contentSha256, before.contentSha256);
  assert.deepEqual(await readPackageSource(root), after);
});

test('nonignored untracked source participates while ignored build output and dependencies do not', async (t) => {
  const { root } = await fixture(t);
  const extra = path.join(root, '\u7814\u7a76 module.js');
  await fs.writeFile(extra, 'untracked first');
  const first = await readPackageSource(root);
  await fs.writeFile(extra, 'untracked newer');
  const second = await readPackageSource(root);
  assert.equal(first.changes, second.changes);
  assert.notEqual(first.contentSha256, second.contentSha256);
  for (const folder of ['dist', 'node_modules', '.verification']) {
    await fs.mkdir(path.join(root, folder));
    await fs.writeFile(path.join(root, folder, 'generated.js'), 'generated');
  }
  assert.deepEqual(await readPackageSource(root), second);
  await fs.rename(extra, path.join(root, 'renamed.js'));
  assert.notEqual((await readPackageSource(root)).contentSha256, second.contentSha256);
});

test('tracked inputs remain covered even if they match an ignore rule, and deletion is represented', async (t) => {
  const { root, git } = await fixture(t);
  await fs.mkdir(path.join(root, 'dist'));
  const input = path.join(root, 'dist', 'tracked-input.js');
  await fs.writeFile(input, 'authored and tracked');
  git('add', '--force', 'dist/tracked-input.js');
  const before = await readPackageSource(root);
  await fs.writeFile(input, 'modified tracked input');
  const changed = await readPackageSource(root);
  assert.notEqual(before.contentSha256, changed.contentSha256);
  await fs.rm(input);
  const missing = await readPackageSource(root);
  assert.notEqual(missing.contentSha256, changed.contentSha256);
  assert.equal(missing.fileCount, changed.fileCount);
});

test('source helper CLI returns the same content identity as its reusable API', async (t) => {
  const { root } = await fixture(t);
  const script = fileURLToPath(new URL('./package-source.mjs', import.meta.url));
  const result = JSON.parse(
    execFileSync(process.execPath, [script, root], {
      encoding: 'utf8',
      windowsHide: true,
    }),
  );
  assert.deepEqual(result, await readPackageSource(root));
  assert.match(result.contentSha256, /^[a-f0-9]{64}$/);
  assert.equal(result.changes, '');
});
