import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { projectTestDirectory } from './project-directory.test-utils';
import { openPptdStore, type PptdStore } from './store';
import type {
  CreatePageCheckpointRequest,
  CreateProjectCheckpointsRequest,
  PptdOperation,
} from './types';

const temporary: string[] = [];
const stores: PptdStore[] = [];
afterEach(async () => {
  await Promise.allSettled(stores.splice(0).map((store) => store.close()));
  await Promise.all(
    temporary.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })),
  );
});

async function fixture() {
  const directory = await projectTestDirectory('huandeng-checkpoints-', [
    'project',
    'moved-project',
  ]);
  temporary.push(directory);
  const root = path.join(directory, 'project');
  await fs.mkdir(path.join(root, 'pages'), { recursive: true });
  await fs.mkdir(path.join(root, 'media'));
  const entryPath = path.join(root, 'deck.pptd');
  await fs.writeFile(entryPath, 'size: [960, 540]\npages: [pages/a.page, pages/b.page]\n');
  const source =
    '# Preserve author comments\nelements:\n  - elementId: figure\n    elementType: image\n    bounds: [10, 20, 300, 200]\n    src: media/figure.png\n    opaque: { preserve: true }\nnotes: Original\n';
  await fs.writeFile(path.join(root, 'pages/a.page'), source);
  await fs.writeFile(path.join(root, 'pages/b.page'), source.replace('Original', 'Sibling'));
  await fs.writeFile(path.join(root, 'media/figure.png'), 'original image bytes');
  const store = await openPptdStore({ entryPath, stateDir: path.join(directory, 'runtime') });
  stores.push(store);
  return { store, directory, root, source, entryPath };
}

function edit(store: PptdStore, operations: PptdOperation[]) {
  const snapshot = store.getSnapshot();
  return store.commit({
    requestId: randomUUID(),
    deckId: snapshot.deckId,
    actor: 'test',
    expected: {
      pages: Object.fromEntries(snapshot.pages.map((page) => [page.pageId, page.pageRevision])),
      manifest: snapshot.manifestRevision,
      metadata: snapshot.metadataRevision,
    },
    operations,
  });
}

function checkpoint(store: PptdStore, label = 'Evidence complete'): CreatePageCheckpointRequest {
  const snapshot = store.getSnapshot();
  return {
    pageId: snapshot.pages[0].pageId,
    requestId: randomUUID(),
    label,
    expectedPageRevision: snapshot.pages[0].pageRevision,
    expectedMetadataRevision: snapshot.metadataRevision,
    actor: 'human',
  };
}

function projectCheckpoint(store: PptdStore): CreateProjectCheckpointsRequest {
  const snapshot = store.getSnapshot();
  return {
    requestId: randomUUID(),
    deckId: snapshot.deckId,
    epoch: snapshot.epoch,
    label: 'Research checkpoint',
    expected: {
      manifest: snapshot.manifestRevision,
      metadata: snapshot.metadataRevision,
      pages: Object.fromEntries(snapshot.pages.map((page) => [page.pageId, page.renderRevision])),
    },
  };
}

describe('one-click Project checkpoints', () => {
  it('keeps healthy checkpoints visible when a sibling is corrupt, and rejects corrupt restore', async () => {
    const { store, root } = await fixture();
    const first = await store.createPageCheckpoint(checkpoint(store, 'Healthy'));
    const pageId = first.pageId;
    await edit(store, [{ op: 'page.notes.set', pageId, text: 'Second' }]);
    const broken = await store.createPageCheckpoint(checkpoint(store, 'Corrupt'));
    const directory = path.join(root, '.huandeng/checkpoints');
    const files = await fs.readdir(directory, { recursive: true });
    const file = files.find((name) => name.endsWith(broken.versionId.slice(11) + '.json'))!;
    await fs.writeFile(path.join(directory, file), '{truncated');
    const result = await store.pageCheckpointListing(pageId);
    expect(result.versions.map((item) => item.versionId)).toEqual([first.versionId]);
    expect(result.failures).toEqual([{ versionId: broken.versionId, message: expect.any(String) }]);
    expect(await store.pageCheckpoints(pageId)).toHaveLength(1);
    await expect(store.readPageVersion(pageId, broken.versionId)).rejects.toThrow();
  });

  it('isolates malformed checkpoint summaries before sorting healthy versions', async () => {
    const { store, root } = await fixture();
    const healthy = await store.createPageCheckpoint(checkpoint(store));
    const directory = path.join(root, '.huandeng/checkpoints');
    const files = await fs.readdir(directory, { recursive: true });
    const file = files.find((name) => name.endsWith(healthy.versionId.slice(11) + '.json'))!;
    const bad = JSON.parse(await fs.readFile(path.join(directory, file), 'utf8'));
    bad.summary.versionId = 'checkpoint:' + 'f'.repeat(32);
    bad.summary.createdAt = 7;
    const malformed = path.join(directory, path.dirname(file), 'f'.repeat(32) + '.json');
    await fs.writeFile(malformed, JSON.stringify(bad));
    const result = await store.pageCheckpointListing(healthy.pageId);
    expect(result.versions).toHaveLength(1);
    expect(result.failures).toEqual([
      {
        versionId: bad.summary.versionId,
        message: expect.stringContaining('Invalid saved page checkpoint'),
      },
    ]);
    await expect(store.readPageVersion(healthy.pageId, bad.summary.versionId)).rejects.toThrow();
  });
  it('establishes a first baseline, then takes checkpoints only for changed Main Slides', async () => {
    const { store } = await fixture();
    const [first, second] = store.getSnapshot().pages;
    const original = await store.createProjectCheckpoints(projectCheckpoint(store));
    expect(original.saved.map((version) => version.pageId)).toEqual([first.pageId, second.pageId]);
    expect(original).toMatchObject({ baselines: 2, unchanged: 0, failed: [] });

    const snapshotBefore = store.getSnapshot();
    expect(await store.createProjectCheckpoints(projectCheckpoint(store))).toEqual({
      saved: [],
      baselines: 0,
      unchanged: 2,
      failed: [],
    });
    expect(store.getSnapshot()).toEqual(snapshotBefore);

    await edit(store, [{ op: 'page.notes.set', pageId: first.pageId, text: 'A new result' }]);
    const next = await store.createProjectCheckpoints(projectCheckpoint(store));
    expect(next.saved.map((version) => version.pageId)).toEqual([first.pageId]);
    expect(next).toMatchObject({ baselines: 0, unchanged: 1, failed: [] });
    expect(
      (await store.readPageVersion(first.pageId, next.saved[0].versionId)).page.data.notes,
    ).toBe('A new result');
    expect(await store.pageCheckpoints(second.pageId)).toHaveLength(1);
  });

  it('compares the most recent checkpoint, not any matching older version', async () => {
    const { store } = await fixture();
    const first = store.getSnapshot().pages[0];
    const original = await store.createPageCheckpoint(checkpoint(store));
    await edit(store, [{ op: 'page.notes.set', pageId: first.pageId, text: 'Second version' }]);
    await store.createPageCheckpoint(checkpoint(store, 'Second version'));
    await store.restorePageVersion({
      pageId: first.pageId,
      versionId: original.versionId,
      requestId: randomUUID(),
      expectedPageRevision: store.readPage(first.pageId).pageRevision,
      expectedMetadataRevision: store.getSnapshot().metadataRevision,
    });
    const result = await store.createProjectCheckpoints(projectCheckpoint(store));
    const saved = result.saved.find((version) => version.pageId === first.pageId);
    expect(saved).toBeDefined();
    expect((await store.readPageVersion(first.pageId, saved!.versionId)).page.data.notes).toBe(
      'Original',
    );
    expect(await store.pageCheckpoints(first.pageId)).toHaveLength(3);
    expect(await store.createProjectCheckpoints(projectCheckpoint(store))).toMatchObject({
      saved: [],
      unchanged: 2,
    });
  });

  it('skips reordering but captures new bytes at the same asset path', async () => {
    const { store, root } = await fixture();
    const [first, second] = store.getSnapshot().pages;
    const baseline = await store.createProjectCheckpoints(projectCheckpoint(store));
    await edit(store, [{ op: 'page.move', pageId: first.pageId, afterPageId: second.pageId }]);
    expect(await store.createProjectCheckpoints(projectCheckpoint(store))).toMatchObject({
      saved: [],
      unchanged: 2,
    });

    const stale = projectCheckpoint(store);
    await fs.writeFile(path.join(root, 'media/figure.png'), 'new science figure bytes');
    await expect(store.createProjectCheckpoints(stale)).rejects.toMatchObject({
      code: 'REVISION_CONFLICT',
    });
    expect(await store.pageCheckpoints(first.pageId)).toHaveLength(1);
    expect(await store.pageCheckpoints(second.pageId)).toHaveLength(1);
    await store.refreshExternal();
    const result = await store.createProjectCheckpoints(projectCheckpoint(store));
    expect(result.saved.map((version) => version.pageId)).toEqual([second.pageId, first.pageId]);
    expect(result.baselines).toBe(0);
    const old = baseline.saved.find((version) => version.pageId === first.pageId)!;
    const oldVersion = await store.readPageVersion(first.pageId, old.versionId);
    const figure = oldVersion.page.data.elements[0];
    expect(
      typeof figure.src === 'string' && (await fs.readFile(path.join(root, figure.src), 'utf8')),
    ).toBe('original image bytes');
  });

  it('reports a failed page without claiming it was captured or overwriting another page', async () => {
    const { store } = await fixture();
    const [first, second] = store.getSnapshot().pages;
    await store.createProjectCheckpoints(projectCheckpoint(store));
    await edit(store, [
      {
        op: 'element.patch',
        pageId: first.pageId,
        elementId: 'figure',
        set: { src: 'media/missing.png' },
      },
      {
        op: 'page.notes.set',
        pageId: second.pageId,
        text: 'Saved despite the missing figure elsewhere',
      },
    ]);
    const result = await store.createProjectCheckpoints(projectCheckpoint(store));
    expect(result.saved.map((version) => version.pageId)).toEqual([second.pageId]);
    expect(result.failed).toMatchObject([{ pageId: first.pageId }]);
    expect(result.unchanged).toBe(0);
    expect(await store.pageCheckpoints(first.pageId)).toHaveLength(1);
  });
});

describe('named portable page versions', () => {
  it('requires local image bytes while preserving external scientific citations', async () => {
    const { store } = await fixture();
    const pageId = store.getSnapshot().pages[0].pageId;
    await edit(store, [
      {
        op: 'element.patch',
        pageId,
        elementId: 'figure',
        set: { citation: { url: 'https://example.org/paper' } },
      },
    ]);
    await expect(store.createPageCheckpoint(checkpoint(store))).resolves.toMatchObject({
      kind: 'checkpoint',
    });
    await edit(store, [
      {
        op: 'element.patch',
        pageId,
        elementId: 'figure',
        set: { src: 'https://example.org/figure.png' },
      },
    ]);
    await expect(store.createPageCheckpoint(checkpoint(store))).rejects.toMatchObject({
      code: 'INVALID_DOCUMENT',
    });
  });

  it('keeps autosave operations separate from explicit milestones and retries idempotently', async () => {
    const { store, root, source } = await fixture();
    const page = store.getSnapshot().pages[0];
    expect(await store.pageCheckpoints(page.pageId)).toEqual([]);
    for (let index = 0; index < 5; index++)
      await edit(store, [{ op: 'page.notes.set', pageId: page.pageId, text: `Draft ${index}` }]);
    expect((await store.pageHistory(page.pageId)).length).toBeGreaterThan(5);
    expect(await store.pageCheckpoints(page.pageId)).toEqual([]);
    const before = await fs.readFile(path.join(root, page.path), 'utf8');
    const request = checkpoint(store);
    const saved = await store.createPageCheckpoint(request);
    expect(saved).toMatchObject({
      kind: 'checkpoint',
      summary: 'Evidence complete',
      current: true,
    });
    expect(await fs.readFile(path.join(root, page.path), 'utf8')).toBe(before);
    expect(await fs.readFile(path.join(root, 'pages/b.page'), 'utf8')).toBe(
      source.replace('Original', 'Sibling'),
    );
    await edit(store, [{ op: 'page.notes.set', pageId: page.pageId, text: 'New draft' }]);
    expect(await store.createPageCheckpoint(request)).toEqual(saved);
    await expect(
      store.createPageCheckpoint({ ...request, label: 'Different' }),
    ).rejects.toMatchObject({ code: 'REQUEST_ID_REUSE' });
    expect(await store.pageCheckpoints(page.pageId)).toMatchObject([
      { versionId: saved.versionId, current: false },
    ]);
    await expect(
      store.createPageCheckpoint({ ...request, requestId: randomUUID() }),
    ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
  });

  it('restores archived assets without overwriting shared media and survives a project move', async () => {
    const { store, root, directory, source } = await fixture();
    const [first, sibling] = store.getSnapshot().pages;
    const saved = await store.createPageCheckpoint(checkpoint(store));
    await fs.writeFile(path.join(root, 'media/figure.png'), 'new image bytes');
    await store.refreshExternal();
    await edit(store, [{ op: 'page.notes.set', pageId: first.pageId, text: 'New draft' }]);
    const preview = await store.readPageVersion(first.pageId, saved.versionId);
    expect(preview.assets).toBe('archived');
    const archive = String(preview.page.data.elements[0].src);
    expect(archive).toMatch(/^media\/\.huandeng-versions\/[a-f0-9]{64}\.png$/);
    expect(await fs.readFile(path.join(root, archive), 'utf8')).toBe('original image bytes');
    await store.restorePageVersion({
      pageId: first.pageId,
      versionId: saved.versionId,
      requestId: randomUUID(),
      expectedPageRevision: store.readPage(first.pageId).pageRevision,
      expectedMetadataRevision: store.getSnapshot().metadataRevision,
    });
    expect(store.readPage(first.pageId).data.notes).toBe('Original');
    expect(store.readPage(first.pageId).data.elements[0].src).toBe(archive);
    expect(store.readPage(first.pageId).metadata.label).toBe(first.metadata.label);
    expect(await fs.readFile(path.join(root, 'media/figure.png'), 'utf8')).toBe('new image bytes');
    expect(await fs.readFile(path.join(root, sibling.path), 'utf8')).toBe(
      source.replace('Original', 'Sibling'),
    );
    expect(await fs.readFile(path.join(root, first.path), 'utf8')).toContain(
      '# Preserve author comments',
    );
    expect((await store.pageCheckpoints(first.pageId))[0].current).toBe(true);
    await store.close();
    const moved = path.join(directory, 'moved-project');
    await fs.cp(root, moved, { recursive: true });
    const reopened = await openPptdStore({
      entryPath: path.join(moved, 'deck.pptd'),
      stateDir: path.join(directory, 'new-runtime'),
    });
    stores.push(reopened);
    expect((await reopened.pageCheckpoints(first.pageId))[0].versionId).toBe(saved.versionId);
    expect(
      (await reopened.readPageVersion(first.pageId, saved.versionId)).page.data.elements[0].src,
    ).toBe(archive);
  });

  it('rejects corrupted archives and read-only version creation', async () => {
    const { store, root, directory, entryPath } = await fixture();
    const request = checkpoint(store);
    const saved = await store.createPageCheckpoint(request);
    const preview = await store.readPageVersion(request.pageId, saved.versionId);
    await fs.writeFile(path.join(root, String(preview.page.data.elements[0].src)), 'corrupted');
    await expect(store.readPageVersion(request.pageId, saved.versionId)).rejects.toMatchObject({
      code: 'INVALID_DOCUMENT',
    });
    await store.close();
    const readOnly = await openPptdStore({
      entryPath,
      stateDir: path.join(directory, 'readonly'),
      readOnly: true,
    });
    stores.push(readOnly);
    await expect(readOnly.createPageCheckpoint(request)).rejects.toMatchObject({
      code: 'READ_ONLY',
    });
  });

  it('keeps readable labels stable after reorder and never reuses a removed label', async () => {
    const { store } = await fixture();
    const [first, second] = store.getSnapshot().pages;
    expect(first.metadata.label).toBe('S1');
    expect(second.metadata.label).toBe('S2');
    expect(store.readPage('s1').pageId).toBe(first.pageId);
    await edit(store, [
      { op: 'page.move', pageId: first.pageId },
      { op: 'page.remove', pageId: second.pageId },
    ]);
    const added = await edit(store, [{ op: 'page.add' }]);
    expect(store.readPage(added.createdPages[0].pageId).metadata.label).toBe('S3');
    expect(store.readPage('S1').pageId).toBe(first.pageId);
    expect(store.readPage(first.shortCode ?? '').pageId).toBe(first.pageId);
  });
});
