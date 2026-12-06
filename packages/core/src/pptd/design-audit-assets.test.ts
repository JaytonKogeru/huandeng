import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readSlideDesignAudit } from './design-audit-assets';
import { insightFixture } from './project-insights.test-utils';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true });
});

async function imageFixture(count: number) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-large-design-audit-'));
  roots.push(root);
  await fs.mkdir(path.join(root, 'media'));
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+i8b8AAAAASUVORK5CYII=',
    'base64',
  );
  const deck = insightFixture();
  for (let index = 0; index < count; index++) {
    const src = `media/image-${index}.png`;
    await fs.writeFile(path.join(root, src), png);
    deck.pages[index % deck.pages.length].data.elements.push({
      elementId: `image-${index}`,
      elementType: 'image',
      src,
      bounds: [0, 0, 0.5, 0.5],
    });
  }
  return { root, deck };
}

describe('bounded Project image measurements', () => {
  it('measures every image in a large deck beyond the previous 128-image limit', async () => {
    const { root, deck } = await imageFixture(162);
    const report = await readSlideDesignAudit(root, deck);
    expect(report.assetInspection).toEqual({
      measured: 162,
      omitted: [],
      truncated: false,
      maxAssets: 1024,
      maxHeaderBytes: 512 * 1024,
    });
    const images = report.pages.flatMap((page) => page.images);
    expect(images).toHaveLength(162);
    expect(images.every((image) => image.status === 'measured' && image.sampling === 1)).toBe(true);
    expect(report.truncated).toBe(false);
  });

  it('keeps the larger limit bounded and reports unmeasured images past it', async () => {
    const { root, deck } = await imageFixture(1025);
    const report = await readSlideDesignAudit(root, deck);
    expect(report.assetInspection).toEqual({
      measured: 1024,
      omitted: [],
      truncated: true,
      maxAssets: 1024,
      maxHeaderBytes: 512 * 1024,
    });
    const images = report.pages.flatMap((page) => page.images);
    expect(images.filter((image) => image.status === 'measured')).toHaveLength(1024);
    expect(images.filter((image) => image.status === 'unmeasured')).toHaveLength(1);
    expect(report.truncated).toBe(true);
  }, 20000);

  it('still reports oversized and unreadable files without assigning measurements', async () => {
    const { root, deck } = await imageFixture(1);
    await fs.truncate(path.join(root, 'media/image-0.png'), 64 * 1024 * 1024 + 1);
    await fs.writeFile(path.join(root, 'media/invalid.png'), 'not an image');
    deck.pages[0].data.elements.push({
      elementId: 'invalid',
      elementType: 'image',
      src: 'media/invalid.png',
      bounds: [0, 0, 1, 1],
    });
    const report = await readSlideDesignAudit(root, deck);
    expect(report.assetInspection?.measured).toBe(0);
    expect(report.assetInspection?.omitted).toEqual([
      { source: 'media/image-0.png', reason: 'file-size-limit' },
      { source: 'media/invalid.png', reason: 'unreadable-image-header' },
    ]);
    expect(report.pages[0].images.every((image) => image.status === 'unmeasured')).toBe(true);
  });
  it('reads actual headers and rejects linked, external and escaping sources', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-design-audit-'));
    roots.push(root);
    await fs.mkdir(path.join(root, 'media'));
    const header = Buffer.alloc(24);
    header.set([0x89, 0x50, 0x4e, 0x47]);
    header.writeUInt32BE(192, 16);
    header.writeUInt32BE(119, 20);
    await fs.writeFile(path.join(root, 'media/capture.png'), header);
    const deck = insightFixture();
    deck.pages[0].data.elements = [
      'media/capture.png',
      '../capture.png',
      'https://example.com/capture.png',
    ].map((src, index) => ({
      elementId: `image-${index}`,
      elementType: 'image',
      src,
      bounds: [0, 0, 400, 248],
    }));
    const report = await readSlideDesignAudit(root, deck);
    expect(report.assetInspection).toMatchObject({ measured: 1, truncated: false });
    expect(report.assetInspection?.omitted.map((item) => item.reason)).toEqual([
      'non-project-source',
      'non-project-source',
    ]);
    expect(report.pages[0].images[0].sampling).toBe(0.24);
    await fs.symlink(
      path.join(root, 'media'),
      path.join(root, 'linked'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    deck.pages[0].data.elements = [
      { elementId: 'linked', elementType: 'image', src: 'linked/capture.png' },
    ];
    expect((await readSlideDesignAudit(root, deck)).assetInspection?.omitted).toEqual([
      { source: 'linked/capture.png', reason: 'linked-source' },
    ]);
  });
});
