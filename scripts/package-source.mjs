import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export async function readPackageSource(directory) {
  const git = (...args) =>
    execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', directory, ...args], {
      encoding: 'utf8',
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
    });
  const root = await fs.realpath(git('rev-parse', '--show-toplevel').trim());
  directory = root;
  const revision = git('rev-parse', 'HEAD').trim();
  const changes = git('status', '--porcelain', '--untracked-files=all').trimEnd();
  const indexedModes = new Map();
  for (const record of git('ls-files', '--stage', '-z').split('\0').filter(Boolean)) {
    const separator = record.indexOf('\t');
    const [mode, , stage] = record.slice(0, separator).split(' ');
    if (separator <= 0 || stage !== '0')
      throw new Error('Resolve the Git index before fingerprinting package sources.');
    indexedModes.set(record.slice(separator + 1), mode);
  }
  const files = [
    ...new Set(
      git('ls-files', '--cached', '--others', '--exclude-standard', '-z')
        .split('\0')
        .filter(Boolean),
    ),
  ].sort();
  // v2 records link pointer bytes consistently across native and core.symlinks=false checkouts.
  const hash = createHash('sha256').update('huandeng-package-source-v2\0');
  for (const file of files) {
    const absolute = path.resolve(directory, file);
    const relative = path.relative(root, absolute);
    if (relative.startsWith('..' + path.sep) || path.isAbsolute(relative))
      throw new Error(`Package source escaped the repository: ${file}`);
    let stats;
    try {
      stats = await fs.lstat(absolute);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      hash.update(JSON.stringify([file, 'missing']) + '\n');
      continue;
    }
    if (!stats.isFile() && !stats.isSymbolicLink())
      throw new Error(`Package source must be a file, not an unchecked directory: ${file}`);
    const nativeLink = stats.isSymbolicLink();
    const isLink = nativeLink || indexedModes.get(file) === '120000';
    const bytes = nativeLink
      ? await fs.readlink(absolute, { encoding: 'buffer' })
      : await fs.readFile(absolute);
    hash.update(
      JSON.stringify([
        file,
        isLink ? 'symlink' : 'file',
        isLink ? 0 : stats.mode & 0o111,
        isLink ? bytes.toString('utf8') : null,
        createHash('sha256').update(bytes).digest('hex'),
      ]) + '\n',
    );
  }
  return { revision, changes, contentSha256: hash.digest('hex'), fileCount: files.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  process.stdout.write(
    `${JSON.stringify(await readPackageSource(path.resolve(process.argv[2] ?? '.')))}\n`,
  );
