import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { initializeProject } from './project-initialize.cjs';
import { openPptdStore } from './store';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true });
});

it('initializes a portable parseable Project and refuses to overwrite it', async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-init-'));
  roots.push(parent);
  const directory = path.join(parent, 'A new Project');
  const created = await initializeProject(directory, { title: 'A clear "story"' });
  const store = await openPptdStore({ entryPath: created.entry, readOnly: true });
  expect(store.getSnapshot().pages).toHaveLength(1);
  expect(store.getSnapshot().title).toBe('A clear "story"');
  await store.close();
  const guidance = await fs.readFile(path.join(directory, 'AGENTS.md'), 'utf8');
  for (const requirement of [
    'mission',
    'reasoning input',
    'native table',
    'bilingual correspondence',
    'Audit → Spec → Implement → Validate → Release',
    'representative composition plans (Frame)',
    'acknowledgments',
  ])
    expect(guidance).toContain(requirement);
  expect(guidance).not.toContain('Start with white backgrounds');
  expect(guidance).not.toContain('Keep ordinary backgrounds white');
  await fs.appendFile(created.entry, '# Preserve this authored content\n');
  await expect(initializeProject(directory)).rejects.toMatchObject({ code: 'EEXIST' });
  expect(await fs.readFile(created.entry, 'utf8')).toContain('Preserve this authored content');
});

it('preserves concurrent files, including files inside a published folder, when publication fails', async () => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-init-race-'));
  roots.push(parent);
  const root = path.join(parent, 'project');
  const rename = fs.rename.bind(fs),
    copy = fs.copyFile.bind(fs);
  const publish = async (
    source: Parameters<typeof fs.rename>[0],
    target: Parameters<typeof fs.rename>[1],
    operation: typeof rename,
  ) => {
    if (String(target) === path.join(root, 'deck.pptd')) {
      await fs.writeFile(path.join(root, 'foreign.txt'), 'concurrent root file');
      await fs.appendFile(path.join(root, '.gitignore'), '# authored while creating\n');
      await fs.writeFile(path.join(root, 'pages', 'foreign.txt'), 'concurrent nested file');
      throw new Error('publish EIO');
    }
    return operation(source, target);
  };
  const renameFault = vi
    .spyOn(fs, 'rename')
    .mockImplementation((source, target) => publish(source, target, rename));
  const copyFault = vi
    .spyOn(fs, 'copyFile')
    .mockImplementation((source, target, mode) =>
      publish(source, target, (from, to) => copy(from, to, mode)),
    );
  try {
    await expect(initializeProject(root)).rejects.toThrow('publish EIO');
    expect(await fs.readFile(path.join(root, 'foreign.txt'), 'utf8')).toBe('concurrent root file');
    expect(await fs.readFile(path.join(root, 'pages', 'foreign.txt'), 'utf8')).toBe(
      'concurrent nested file',
    );
    expect(await fs.readFile(path.join(root, '.gitignore'), 'utf8')).toContain(
      '# authored while creating',
    );
    expect(await fs.readdir(parent)).toEqual(['project']);
  } finally {
    renameFault.mockRestore();
    copyFault.mockRestore();
  }
});
