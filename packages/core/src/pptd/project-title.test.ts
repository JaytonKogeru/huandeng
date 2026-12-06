import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { projectTestDirectory } from './project-directory.test-utils';
import { projectTitle } from './project-title';
import { openPptdStore, type PptdStore } from './store';
import type { TransactionRequest } from './types';

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function fixture() {
  const directory = await projectTestDirectory('huandeng-title-');
  cleanups.push(() => fs.rm(directory, { recursive: true, force: true }));
  const root = path.join(directory, 'project');
  await fs.mkdir(path.join(root, 'pages'), { recursive: true });
  const entryPath = path.join(root, 'deck.pptd');
  const original =
    '# Authored manifest\ntitle: Old title # keep this\nsize: [960, 540]\npages: [pages/one.page]\nopaque: { keep: true }\n';
  await fs.writeFile(entryPath, original);
  await fs.writeFile(path.join(root, 'pages/one.page'), 'elements: []\nnotes: Keep these notes\n');
  const store = await openPptdStore({ entryPath, stateDir: path.join(directory, 'state') });
  cleanups.push(() => store.close());
  return { store, entryPath, original };
}

function rename(store: PptdStore, title: string): TransactionRequest {
  const deck = store.getSnapshot();
  return {
    requestId: randomUUID(),
    actor: 'title-test',
    deckId: deck.deckId,
    expected: { manifest: deck.manifestRevision },
    operations: [{ op: 'project.title.set', title }],
  };
}

describe('shared Project title transaction', () => {
  it('previews, preserves unrelated source and pages, commits and undoes the manifest title', async () => {
    const { store, entryPath, original } = await fixture();
    const before = store.getSnapshot();
    const request = rename(store, '  提瓦特跨国养殖集团  ');
    const preview = await store.preview(request);
    expect(await fs.readFile(entryPath, 'utf8')).toBe(original);
    expect(preview.changes).toContainEqual(
      expect.objectContaining({ target: 'manifest', field: 'title' }),
    );
    const receipt = await store.commit(request, preview.previewHash);
    expect(store.getSnapshot().title).toBe('提瓦特跨国养殖集团');
    const changed = await fs.readFile(entryPath, 'utf8');
    expect(changed).toContain('# keep this');
    expect(changed).toContain('opaque: { keep: true }');
    expect(store.getSnapshot().pages.map((page) => page.pageRevision)).toEqual(
      before.pages.map((page) => page.pageRevision),
    );
    expect(store.getSnapshot().metadataRevision).toBe(before.metadataRevision);
    await store.undo(receipt.operationId);
    expect(await fs.readFile(entryPath, 'utf8')).toBe(original);
  });
  it('rejects a missing or stale manifest revision and a changed preview payload', async () => {
    const { store } = await fixture();
    const stale = rename(store, 'Stale');
    const missing = rename(store, 'Missing');
    delete missing.expected.manifest;
    await expect(store.commit(missing)).rejects.toMatchObject({ code: 'MISSING_PRECONDITION' });
    const current = rename(store, 'Current');
    const preview = await store.preview(current);
    await expect(
      store.commit(
        { ...current, operations: [{ op: 'project.title.set', title: 'Changed' }] },
        preview.previewHash,
      ),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    await store.commit(current, preview.previewHash);
    await expect(store.commit(stale)).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    expect(store.getSnapshot().title).toBe('Current');
  });
  it.each(['', '   ', 'first\nsecond', 'bad\u0000title', 'bad\u2028line', 'x'.repeat(241)])(
    'rejects invalid title %j',
    (title) => {
      expect(() => projectTitle(title)).toThrow();
    },
  );
});
