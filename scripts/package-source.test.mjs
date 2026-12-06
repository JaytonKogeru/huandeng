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

test('native directory links and Git placeholders fingerprint only their target path', async (t) => {
  const { root, git } = await fixture(t);
  const target = path.join(root, '.verification', '\u7814\u7a76 skill');
  const link = path.join(root, 'linked-skill');
  await fs.mkdir(target, { recursive: true });
  await fs.writeFile(path.join(target, 'evidence.md'), 'Original target contents');
  try {
    await fs.symlink(path.relative(root, target), link, 'dir');
  } catch (error) {
    if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code))
      throw error;
    await fs.symlink(target, link, 'junction');
    t.diagnostic(
      'Using a native Windows directory junction because symlink creation is unavailable.',
    );
  }
  assert.equal((await fs.lstat(link)).isSymbolicLink(), true);
  // Junctions may expose an absolute target: index the actual pointer bytes, not an assumed path.
  const targetBytes = await fs.readlink(link, { encoding: 'buffer' });
  const objectId = execFileSync('git', ['-C', root, 'hash-object', '-w', '--stdin'], {
    input: targetBytes,
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
  git('update-index', '--add', '--cacheinfo', '120000,' + objectId + ',linked-skill');
  const native = await readPackageSource(root);
  await fs.writeFile(path.join(target, 'evidence.md'), 'Changed target contents');
  await fs.writeFile(path.join(target, 'new-evidence.md'), 'New target file');
  assert.equal((await readPackageSource(root)).contentSha256, native.contentSha256);
  await fs.rm(target, { recursive: true });
  assert.equal((await readPackageSource(root)).contentSha256, native.contentSha256);

  await fs.unlink(link);
  await fs.writeFile(link, targetBytes);
  git('config', 'core.symlinks', 'false');
  const placeholder = await readPackageSource(root);
  assert.equal(placeholder.contentSha256, native.contentSha256);
  assert.equal(placeholder.fileCount, native.fileCount);
  await fs.writeFile(link, Buffer.concat([targetBytes, Buffer.from('-changed')]));
  assert.notEqual((await readPackageSource(root)).contentSha256, placeholder.contentSha256);
  await fs.writeFile(link, targetBytes);
  git('update-index', '--cacheinfo', '100644,' + objectId + ',linked-skill');
  assert.notEqual((await readPackageSource(root)).contentSha256, placeholder.contentSha256);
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
