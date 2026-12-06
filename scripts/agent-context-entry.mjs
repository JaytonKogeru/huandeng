import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

export function contextPath(root, relative) {
  assert.ok(
    typeof relative === 'string' &&
      relative.length > 0 &&
      relative !== '.' &&
      !relative.includes('\0') &&
      !path.posix.isAbsolute(relative) &&
      !path.win32.parse(relative).root &&
      !relative.split(/[\\/]/).includes('..'),
    'Repository-relative context path required.',
  );
  return path.join(root, relative);
}

export function indexedContextModes(root) {
  const modes = new Map();
  const records = execFileSync('git', ['ls-files', '--stage', '-z'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\0')
    .filter(Boolean);
  for (const record of records) {
    const separator = record.indexOf('\t');
    const [mode, , stage] = record.slice(0, separator).split(' ');
    assert.ok(separator > 0 && stage === '0', 'Resolve the Git index before inventorying context.');
    modes.set(record.slice(separator + 1), mode);
  }
  return modes;
}

export async function readContextEntry(root, relative, indexedMode) {
  const file = contextPath(root, relative);
  const stat = await fs.lstat(file);
  if (stat.isSymbolicLink()) {
    const bytes = await fs.readlink(file, { encoding: 'buffer' });
    return { type: 'symlink', target: bytes.toString('utf8'), bytes };
  }
  assert.ok(stat.isFile(), 'Context entry must be a file or symbolic link: ' + relative);
  const bytes = await fs.readFile(file);
  if (indexedMode === '120000') return { type: 'symlink', target: bytes.toString('utf8'), bytes };
  return { type: 'file', bytes };
}
