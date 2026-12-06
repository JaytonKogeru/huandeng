import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { type AuthoringAction, planAuthoringAction } from './authoring-actions';
import { buildGroup } from './grouping';
import { projectTestDirectory } from './project-directory.test-utils';
import { openPptdStore, type PptdStore } from './store';
import { tableLayout } from './table-grid';
import type { PptdElement } from './types';

const directories: string[] = [];
const stores: PptdStore[] = [];
afterEach(async () => {
  await Promise.allSettled(stores.splice(0).map((store) => store.close()));
  await Promise.all(
    directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })),
  );
});

async function fixture(options: { grouped?: boolean; animated?: boolean } = {}) {
  const directory = await projectTestDirectory('huandeng-authoring-actions-');
  directories.push(directory);
  const root = path.join(directory, 'project');
  await fs.mkdir(path.join(root, 'pages'), { recursive: true });
  const entryPath = path.join(root, 'deck.pptd');
  await fs.writeFile(
    entryPath,
    'title: Authoring actions\nsize: [960, 540]\npages: [pages/a.page, pages/b.page]\n',
  );
  const elements: PptdElement[] = [
    { elementId: 'a', elementType: 'shape', bounds: [10, 20, 30, 40] },
    {
      elementId: 'b',
      elementType: 'text',
      bounds: [80, 40, 30, 40],
      content: {
        text: '<p><span style="font-size:12px;color:#ff0000">Evidence</span></p>',
        fontSize: 12,
      },
    },
    { elementId: 'c', elementType: 'shape', bounds: [250, 100, 30, 40] },
    {
      elementId: 'table',
      elementType: 'table',
      bounds: [20, 200, 300, 100],
      rows: [
        [{ text: 'A' }, { text: 'B' }],
        [{ text: 'C' }, { text: 'D' }],
      ],
      columnWidths: [0.4, 0.6],
    },
  ];
  if (options.grouped) elements.push(buildGroup(elements, ['a', 'b'], 'pair'));
  const timeline = options.animated
    ? {
        schemaVersion: 2,
        effects: [
          {
            id: 'reveal-a',
            targetId: options.grouped ? 'pair' : 'a',
            kind: 'fade-in',
            trigger: 'click',
            durationMs: 400,
            delayMs: 0,
          },
        ],
      }
    : undefined;
  const source =
    '# Preserve author evidence\n' +
    stringify({ elements, notes: 'Original notes', ...(timeline ? { timeline } : {}) });
  await fs.writeFile(path.join(root, 'pages/a.page'), source);
  const sibling = 'elements: []\nnotes: Untouched sibling source\n';
  await fs.writeFile(path.join(root, 'pages/b.page'), sibling);
  const stateDir = path.join(directory, 'state');
  const store = await openPptdStore({ entryPath, stateDir });
  stores.push(store);
  return {
    store,
    root,
    source,
    sibling,
    entryPath,
    stateDir,
    pageId: store.getSnapshot().pages[0].pageId,
  };
}

function input(store: PptdStore, action: AuthoringAction, requestId = randomUUID()) {
  const snapshot = store.getSnapshot();
  const page = snapshot.pages[0];
  return {
    requestId,
    deckId: snapshot.deckId,
    actor: 'parity-test',
    pageId: page.pageId,
    pageRevision: page.pageRevision,
    action,
  };
}

async function apply(store: PptdStore, action: AuthoringAction) {
  const plan = planAuthoringAction(store.getSnapshot(), input(store, action));
  const preview = await store.preview(plan.transaction);
  const receipt = await store.commit(plan.transaction, preview.previewHash);
  return { ...plan, preview, receipt };
}

describe('Agent authoring plans through the same writer as the Editor', () => {
  it('plans groups without writing, retries identical IDs, persists exactly once and restores with undo/redo', async () => {
    const { store, root, source, sibling, pageId, entryPath, stateDir } = await fixture();
    const request = input(store, { kind: 'group', elementIds: ['a', 'b'] });
    const plan = planAuthoringAction(store.getSnapshot(), request);
    expect(planAuthoringAction(store.getSnapshot(), request)).toEqual(plan);
    expect(await fs.readFile(path.join(root, 'pages/a.page'), 'utf8')).toBe(source);
    const preview = await store.preview(plan.transaction);
    expect(await fs.readFile(path.join(root, 'pages/a.page'), 'utf8')).toBe(source);
    const saved = await store.commit(plan.transaction, preview.previewHash);
    const retry = await store.commit(plan.transaction, preview.previewHash);
    expect(retry.operationId).toBe(saved.operationId);
    expect(
      store
        .readPage(pageId)
        .data.elements.find((item) => item.elementId === plan.selectedElementIds[0]),
    ).toMatchObject({ elementType: 'group', children: ['a', 'b'], bounds: [10, 20, 100, 60] });
    expect(await fs.readFile(path.join(root, 'pages/b.page'), 'utf8')).toBe(sibling);
    const undo = await store.undo(saved.operationId);
    expect(await fs.readFile(path.join(root, 'pages/a.page'), 'utf8')).toBe(source);
    await store.redo(undo.operationId);
    const final = store.readPage(pageId).data;
    await store.close();
    const reopened = await openPptdStore({ entryPath, stateDir });
    stores.push(reopened);
    expect(reopened.readPage(pageId).data).toEqual(final);
  });

  it('rejects stale input and rejects a once-valid preview when a human edits before apply', async () => {
    const { store, pageId } = await fixture();
    const request = input(store, { kind: 'transform', elementId: 'a', bounds: [100, 100, 30, 40] });
    const plan = planAuthoringAction(store.getSnapshot(), request);
    const preview = await store.preview(plan.transaction);
    await apply(store, { kind: 'transform', elementId: 'b', rotation: 15 });
    expect(() => planAuthoringAction(store.getSnapshot(), request)).toThrowError(
      expect.objectContaining({ code: 'REVISION_CONFLICT' }),
    );
    await expect(store.commit(plan.transaction, preview.previewHash)).rejects.toMatchObject({
      code: 'REVISION_CONFLICT',
    });
    expect(store.readPage(pageId).data.elements[0].bounds).toEqual([10, 20, 30, 40]);
  });

  it('aligns rotated and grouped selections without scaling descendants twice', async () => {
    const { store, pageId } = await fixture({ grouped: true });
    await apply(store, {
      kind: 'align',
      elementIds: ['pair', 'a'],
      alignment: 'right',
      reference: 'slide',
    });
    const elements = store.readPage(pageId).data.elements;
    expect(elements.find((item) => item.elementId === 'pair')?.bounds).toEqual([860, 20, 100, 60]);
    expect(elements.find((item) => item.elementId === 'a')?.bounds).toEqual([860, 20, 30, 40]);
    expect(elements.find((item) => item.elementId === 'b')?.bounds).toEqual([930, 40, 30, 40]);
    await apply(store, { kind: 'transform', elementId: 'pair', bounds: [20, 30, 200, 120] });
    expect(
      store.readPage(pageId).data.elements.find((item) => item.elementId === 'a')?.bounds,
    ).toEqual([20, 30, 60, 80]);
  });

  it('distributes object extents and keeps selected group subtrees together in z-order', async () => {
    const { store, pageId } = await fixture();
    await apply(store, { kind: 'distribute', elementIds: ['a', 'b', 'c'], axis: 'x' });
    expect(
      store
        .readPage(pageId)
        .data.elements.slice(0, 3)
        .map((item) => item.bounds?.[0]),
    ).toEqual([10, 130, 250]);
    const grouped = await apply(store, { kind: 'group', elementIds: ['a', 'b'], groupId: 'pair' });
    expect(grouped.selectedElementIds).toEqual(['pair']);
    await apply(store, { kind: 'order', elementIds: ['pair'], direction: 'front' });
    expect(store.readPage(pageId).data.elements.map((item) => item.elementId)).toEqual([
      'c',
      'table',
      'a',
      'b',
      'pair',
    ]);
  });

  it('duplicates native groups with remapped members and matching click animation in one operation', async () => {
    const { store, pageId } = await fixture({ grouped: true, animated: true });
    const result = await apply(store, { kind: 'duplicate', elementIds: ['pair'], offset: 35 });
    const page = store.readPage(pageId).data;
    const copied = page.elements.find((item) => item.elementId === result.selectedElementIds[0]);
    expect(copied).toMatchObject({ elementType: 'group', bounds: [45, 55, 100, 60] });
    if (!copied) throw new Error('The duplicate group was not committed.');
    expect((copied.children as string[]).every((id) => id !== 'a' && id !== 'b')).toBe(true);
    expect(page.timeline).toMatchObject({
      schemaVersion: 2,
      effects: [
        { targetId: 'pair', trigger: 'click' },
        { targetId: copied?.elementId, trigger: 'with-previous' },
      ],
    });
    const undo = await store.undo(result.receipt.operationId);
    expect(store.readPage(pageId).data.elements).toHaveLength(5);
    await store.redo(undo.operationId);
    expect(store.readPage(pageId).data).toEqual(page);
  });

  it('moves a same-Project selection across pages with both page revisions and atomic undo', async () => {
    const { store, pageId } = await fixture({ animated: true });
    const destination = store.getSnapshot().pages[1];
    const result = await apply(store, {
      kind: 'copy',
      elementIds: ['a'],
      targetPageId: destination.pageId,
      targetPageRevision: destination.pageRevision,
      offset: 0,
      removeSource: true,
    });
    expect(store.readPage(pageId).data.elements.some((item) => item.elementId === 'a')).toBe(false);
    const target = store.readPage(destination.pageId).data;
    expect(target.elements[0]).toMatchObject({
      elementId: result.selectedElementIds[0],
      bounds: [10, 20, 30, 40],
    });
    expect(target.timeline).toMatchObject({
      effects: [{ targetId: result.selectedElementIds[0] }],
    });
    expect(result.receipt.changedPages.sort()).toEqual([pageId, destination.pageId].sort());
    await store.undo(result.receipt.operationId);
    expect(store.readPage(pageId).data.elements.some((item) => item.elementId === 'a')).toBe(true);
    expect(store.readPage(destination.pageId).data.elements).toEqual([]);
  });

  it('retains member animation and rejects ungrouping an animated group', async () => {
    const { store, pageId } = await fixture({ grouped: true, animated: true });
    expect(() =>
      planAuthoringAction(
        store.getSnapshot(),
        input(store, { kind: 'ungroup', elementIds: ['pair'] }),
      ),
    ).toThrow(/Remove animation/);
    const snapshot = store.getSnapshot();
    await store.commit({
      requestId: randomUUID(),
      actor: 'test',
      deckId: snapshot.deckId,
      expected: { pages: { [pageId]: store.readPage(pageId).pageRevision } },
      operations: [
        {
          op: 'page.timeline.set',
          pageId,
          timeline: {
            schemaVersion: 2,
            effects: [
              {
                id: 'member',
                targetId: 'a',
                kind: 'appear',
                trigger: 'click',
                durationMs: 0,
                delayMs: 0,
              },
            ],
          },
        },
      ],
    });
    await apply(store, { kind: 'ungroup', elementIds: ['pair'] });
    expect(store.readPage(pageId).data.elements.map((item) => item.elementId)).toEqual([
      'a',
      'b',
      'c',
      'table',
    ]);
    expect(store.readPage(pageId).data.timeline).toMatchObject({ effects: [{ targetId: 'a' }] });
  });

  it('removes a group selection and descendants as one undoable transaction', async () => {
    const { store, pageId, source, root } = await fixture({ grouped: true, animated: true });
    const result = await apply(store, { kind: 'remove', elementIds: ['pair', 'a'] });
    expect(store.readPage(pageId).data.elements.map((item) => item.elementId)).toEqual([
      'c',
      'table',
    ]);
    expect(store.readPage(pageId).data.timeline).toMatchObject({ effects: [] });
    await store.undo(result.receipt.operationId);
    expect(await fs.readFile(path.join(root, 'pages/a.page'), 'utf8')).toBe(source);
  });

  it('merges, edits a covered cell, splits and inserts table rows using the Inspector helpers', async () => {
    const { store, pageId } = await fixture();
    const table = () =>
      store
        .readPage(pageId)
        .data.elements.find((item) => item.elementId === 'table') as PptdElement;
    await apply(store, {
      kind: 'table.merge',
      elementId: 'table',
      start: { row: 0, column: 0 },
      end: { row: 1, column: 1 },
    });
    expect(tableLayout(table()).grid[1][1]).toMatchObject({
      covered: true,
      owner: { row: 0, column: 0 },
    });
    await apply(store, {
      kind: 'table.cell',
      elementId: 'table',
      row: 1,
      column: 1,
      fields: { text: 'Measured data' },
    });
    expect(tableLayout(table()).grid[0][0].cell?.text).toBe('Measured data');
    await apply(store, { kind: 'table.split', elementId: 'table', row: 1, column: 1 });
    await apply(store, {
      kind: 'table.resize',
      elementId: 'table',
      dimension: 'row',
      index: 1,
      operation: 'insert',
    });
    expect(tableLayout(table()).grid).toHaveLength(3);
    expect(tableLayout(table()).grid[0][0].cell?.text).toBe('Measured data');
    expect(table().columnWidths).toEqual([0.4, 0.6]);
    expect(() =>
      planAuthoringAction(
        store.getSnapshot(),
        input(store, {
          kind: 'table.cell',
          elementId: 'table',
          row: 0,
          column: 0,
          fields: { colSpan: 2 },
        }),
      ),
    ).toThrow(/merge or split/);
  });

  it('uses rich-text baseline clearing for whole-object styling while preserving the source text', async () => {
    const { store, pageId } = await fixture();
    await apply(store, {
      kind: 'text.patch',
      elementId: 'b',
      set: { 'content.fontSize': 24, 'content.color': '#112233' },
    });
    const content = store
      .readPage(pageId)
      .data.elements.find((item) => item.elementId === 'b')?.content;
    expect(content).toMatchObject({ fontSize: 24, color: '#112233' });
    expect(content?.text).toContain('Evidence');
    expect(content?.text).not.toMatch(/font-size|#ff0000/);
    await apply(store, {
      kind: 'text.format',
      elementIds: ['b'],
      command: { type: 'format-text', format: 'bold' },
    });
    expect(
      store.readPage(pageId).data.elements.find((item) => item.elementId === 'b')?.content?.bold,
    ).toBe(true);
  });

  it('rejects unsupported, malformed, duplicate, missing and cross-Project inputs before changing files', async () => {
    const { store, source, root } = await fixture();
    const valid = input(store, {
      kind: 'align',
      elementIds: ['a'],
      alignment: 'left',
      reference: 'slide',
    });
    for (const value of [
      { ...valid, deckId: 'another-project' },
      { ...valid, pageId: 'not-a-page' },
      { ...valid, action: { kind: 'remove', elementIds: ['a', 'a'] } },
      { ...valid, action: { kind: 'remove', elementIds: ['missing'] } },
      { ...valid, action: { kind: 'transform', elementId: 'a', bounds: [0, 0, -1, 20] } },
      { ...valid, action: { kind: 'transform', elementId: 'a' } },
      { ...valid, action: { kind: 'distribute', elementIds: ['a', 'b'], axis: 'x' } },
      {
        ...valid,
        action: {
          kind: 'table.resize',
          elementId: 'a',
          dimension: 'row',
          index: 0,
          operation: 'insert',
        },
      },
      {
        ...valid,
        action: {
          kind: 'text.format',
          elementIds: ['b'],
          command: { type: 'text-color', color: 'red' },
        },
      },
      { ...valid, action: { ...valid.action, hiddenOverride: true } },
    ])
      expect(() => planAuthoringAction(store.getSnapshot(), value)).toThrow();
    expect(await fs.readFile(path.join(root, 'pages/a.page'), 'utf8')).toBe(source);
  });
});
