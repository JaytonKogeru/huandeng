import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, it } from 'vitest';
import { PNG_FIXTURE } from './fixtures.test-utils';
import { projectTestDirectory } from './project-directory.test-utils';
import { saveRasterArt } from './raster-art';
import { openPptdStore } from './store';

it('recovers a committed Paint save after cache eviction, page removal and writer restart', async () => {
  const directory = await projectTestDirectory('huandeng-paint-receipt-');
  const root = path.join(directory, 'project'),
    entryPath = path.join(root, 'deck.pptd');
  await fs.mkdir(path.join(root, 'pages'), { recursive: true });
  await fs.writeFile(
    entryPath,
    'title: Durable Paint\nsize: [960, 540]\npages: [pages/a.page, pages/b.page]\n',
  );
  await fs.writeFile(path.join(root, 'pages/a.page'), 'elements: []\n');
  await fs.writeFile(path.join(root, 'pages/b.page'), 'elements: []\n');
  let store = await openPptdStore({ entryPath });
  try {
    const png = Buffer.from(PNG_FIXTURE),
      width = png.readUInt32BE(16),
      height = png.readUInt32BE(20);
    const psd = Buffer.alloc(40 + width * height * 3);
    psd.write('8BPS');
    psd.writeUInt16BE(1, 4);
    psd.writeUInt16BE(3, 12);
    psd.writeUInt32BE(height, 14);
    psd.writeUInt32BE(width, 18);
    psd.writeUInt16BE(8, 22);
    psd.writeUInt16BE(3, 24);
    const [page, sibling] = store.getSnapshot().pages;
    const original = {
      requestId: randomUUID(),
      originClientId: 'old-renderer',
      pageId: page.pageId,
      pageRevision: page.pageRevision,
      png: png.toString('base64'),
      psd: psd.toString('base64'),
    };
    const saved = await saveRasterArt(root, store, original);
    for (let i = 0; i < 9; i++) {
      const current = store.getSnapshot().pages.find((item) => item.pageId === sibling.pageId)!;
      psd[psd.length - 1] = i + 1;
      await saveRasterArt(root, store, {
        ...original,
        requestId: randomUUID(),
        pageId: sibling.pageId,
        pageRevision: current.pageRevision,
        elementId: current.data.elements[0]?.elementId,
        psd: psd.toString('base64'),
      });
    }
    const current = store.getSnapshot();
    await store.commit({
      requestId: randomUUID(),
      actor: 'remove-target',
      deckId: current.deckId,
      expected: {
        pages: { [page.pageId]: current.pages[0].pageRevision },
        manifest: current.manifestRevision,
        metadata: current.metadataRevision,
      },
      operations: [{ op: 'page.remove', pageId: page.pageId }],
    });
    const before = await store.history();
    expect((await saveRasterArt(root, store, original)).operationId).toBe(saved.operationId);
    await store.close();
    store = await openPptdStore({ entryPath });
    expect(
      (await saveRasterArt(root, store, { ...original, originClientId: 'new-renderer' }))
        .operationId,
    ).toBe(saved.operationId);
    await expect(async () =>
      saveRasterArt(root, store, { ...original, psd: psd.toString('base64') }),
    ).rejects.toMatchObject({ code: 'REQUEST_ID_REUSE' });
    await expect(async () =>
      saveRasterArt(root, store, { ...original, pageId: sibling.pageId }),
    ).rejects.toMatchObject({ code: 'REQUEST_ID_REUSE' });
    expect(await store.history()).toHaveLength(before.length);
    expect(store.getSnapshot().pages.find((item) => item.pageId === page.pageId)?.state).not.toBe(
      'active',
    );
  } finally {
    await store.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
}, 15000);
