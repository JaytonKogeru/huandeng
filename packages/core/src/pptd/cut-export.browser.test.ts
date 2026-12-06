import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { readSessionDiscovery } from './client';
import {
  cutExportSheet,
  FIRST_CUT_GIF,
  FOREGROUND_GIF,
  REPEATED_GIF,
  SECOND_CUT_GIF,
} from './cut-export.test-utils';
import { openBrowser } from './export-environment';
import { projectTestDirectory } from './project-directory.test-utils';
import { createPptdStaticServer } from './static-server';
import type { DeckSnapshot } from './types';
import type { ExportJobStatus, ExportResult } from './video-plan';

const authorPage =
  'elements:\n  - elementId: title\n    elementType: text\n    bounds: [60, 45, 520, 85]\n    content: { text: Raw author page, fontSize: 40 }\nnotes: Original notes.\n';
let directory: string;
let project: string;
let server: Awaited<ReturnType<typeof createPptdStaticServer>>;
let snapshot: DeckSnapshot;
let auth: Record<string, string>;
const configuredRenderer = process.env.HUANDENG_CUT_EXPORT_EDITOR_ROOT;
const clientRoot =
  configuredRenderer ?? fileURLToPath(new URL('../../dist/editor', import.meta.url));
const needsRenderer = !configuredRenderer && !existsSync(path.join(clientRoot, 'huandeng.html'));

const api = (name: string) => new URL(`/__pptd/${name}`, server.url);
const post = (endpoint: string, body: unknown) =>
  fetch(api(endpoint), { method: 'POST', headers: auth, body: JSON.stringify(body) });

async function result(endpoint: string, body: unknown): Promise<ExportResult> {
  const response = await post(endpoint, body);
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()) as ExportResult;
}

async function completeMp4(options: unknown) {
  const response = await post('video', options);
  expect(response.status).toBe(202);
  let job = (await response.json()) as ExportJobStatus;
  await vi.waitFor(
    async () => {
      const progress = await fetch(api(`exports/${job.id}/status`), { headers: auth });
      job = (await progress.json()) as ExportJobStatus;
      expect(['completed', 'failed']).toContain(job.state);
    },
    { timeout: 45000, interval: 150 },
  );
  return job;
}

beforeAll(async () => {
  if (needsRenderer) return;
  directory = await projectTestDirectory('huandeng-cut-outputs-', ['project', 'runtime']);
  project = path.join(directory, 'project');
  await Promise.all(
    ['pages', 'media', 'assets'].map((name) =>
      fs.mkdir(path.join(project, name), { recursive: true }),
    ),
  );
  for (const name of ['a.page', 'b.page', 'c.page'])
    await fs.writeFile(path.join(project, 'pages', name), authorPage);
  const entry = path.join(project, 'deck.pptd');
  await fs.writeFile(
    entry,
    'title: Cut output fixture\nsize: [960, 540]\npages: [pages/a.page, pages/b.page, pages/c.page]\n',
  );
  await fs.writeFile(path.join(project, FOREGROUND_GIF), FIRST_CUT_GIF);
  await fs.writeFile(path.join(project, REPEATED_GIF), SECOND_CUT_GIF);
  vi.stubEnv('HUANDENG_DECK', entry);
  vi.stubEnv('HUANDENG_READ_ONLY', '0');
  vi.stubEnv('HUANDENG_RUNTIME_DIR', path.join(directory, 'runtime'));
  server = await createPptdStaticServer({ clientRoot, port: 0 });
  const discovery = await readSessionDiscovery({ entry, url: server.url });
  auth = { 'x-huandeng-token': discovery.agentToken, 'content-type': 'application/json' };
  const read = async () =>
    (await (await fetch(api('session'), { headers: auth })).json()) as DeckSnapshot;
  const raw = await read();
  const sheet = cutExportSheet(raw, null, `main:${raw.pages[2].pageId}`);
  const saved = await post('transactions', {
    requestId: randomUUID(),
    deckId: raw.deckId,
    actor: 'cut-export-acceptance',
    expected: {
      manifest: raw.manifestRevision,
      metadata: raw.metadataRevision,
      pages: { [raw.pages[1].pageId]: raw.pages[1].pageRevision },
    },
    operations: [
      { op: 'metadata.patch', pageId: raw.pages[1].pageId, set: { hidden: true } },
      { op: 'cut.replace', sheet },
    ],
  });
  if (!saved.ok) throw new Error(await saved.text());
  snapshot = await read();
}, 45000);

afterAll(async () => {
  try {
    await server?.close();
  } finally {
    vi.unstubAllEnvs();
    if (directory) await fs.rm(directory, { recursive: true, force: true });
  }
});

it.skipIf(needsRenderer)(
  'renders composed PNG/PDF and native PPTX while exact source renders stay unchanged',
  async () => {
    const page = snapshot.pages[2];
    const target = { pageId: page.pageId };
    const previewScope = {
      deckId: snapshot.deckId,
      ...target,
      pageRevision: page.pageRevision,
      renderRevision: page.renderRevision,
    };
    expect((await post('render', { ...target, previewScope, includeCut: true })).status).toBe(400);
    expect((await post('export', { format: 'pdf', includeCut: 'true' })).status).toBe(400);
    expect((await post('export', { format: 'zip', includeCut: true })).status).toBe(400);
    const ordinary = await result('render', { ...target, previewScope });
    const cut = await result('render', { ...target, includeCut: true });
    expect(ordinary.fileName).not.toBe(cut.fileName);
    expect(cut.fileName).toMatch(/-cut\.png$/);
    expect(cut.report).toMatchObject({
      cut: true,
      pages: [{ ...target, pageRevision: page.pageRevision }],
    });
    const rawBytes = await fs.readFile(ordinary.file);
    const cutBytes = await fs.readFile(cut.file);
    expect([cutBytes.readUInt32BE(16), cutBytes.readUInt32BE(20)]).toEqual([1920, 1080]);
    const browser = await openBrowser();
    try {
      const frame = await browser.newPage();
      const pixels = await frame.evaluate(
        (base64) =>
          Promise.all(
            base64.map(async (bytes) => {
              const img = new Image();
              img.src = `data:image/png;base64,${bytes}`;
              await img.decode();
              const sample = document.createElement('canvas');
              sample.width = 960;
              sample.height = 540;
              const drawing = sample.getContext('2d');
              if (!drawing) throw new Error('Canvas unavailable');
              drawing.drawImage(img, 0, 0, 960, 540);
              return Array.from(drawing.getImageData(600, 235, 1, 1).data);
            }),
          ),
        [rawBytes.toString('base64'), cutBytes.toString('base64')],
      );
      expect(pixels[0]).toEqual([255, 255, 255, 255]);
      expect([
        [24, 163, 69, 255],
        [36, 102, 209, 255],
      ]).toContainEqual(pixels[1]);
    } finally {
      await browser.close();
    }
    const pdf = await result('export', { format: 'pdf', includeCut: true });
    const pdfText = await fs.readFile(pdf.file, 'latin1');
    expect(pdfText).toMatch(/^%PDF-/);
    expect(pdfText.match(/\/Type \/Page\b/g)).toHaveLength(2);
    expect(pdf.report).toMatchObject({
      format: 'pdf',
      cut: true,
      pages: [{ pageId: snapshot.pages[0].pageId }, target],
    });
    const pptx = await result('export', { format: 'pptx', includeCut: true });
    const parts = unzipSync(await fs.readFile(pptx.file));
    expect(strFromU8(parts['ppt/slides/slide1.xml'])).toContain('1 / 2');
    expect(strFromU8(parts['ppt/slides/slide2.xml'])).toContain('2 / 2');
    expect(strFromU8(parts['ppt/slides/slide2.xml'])).toContain('<p:pic>');
    expect(parts['ppt/slides/slide3.xml']).toBeUndefined();
    const blobs = Object.entries(parts).filter(([name]) => /^ppt\/media\/.*\.gif$/.test(name));
    expect(blobs.map(([, bytes]) => Buffer.from(bytes))).toEqual(
      expect.arrayContaining([FIRST_CUT_GIF, SECOND_CUT_GIF]),
    );
    expect(await fs.readFile(path.join(project, page.path), 'utf8')).toBe(authorPage);
  },
  90000,
);

it.skipIf(needsRenderer)(
  'retains silent H.264 export and the explicit animated-GIF restriction',
  async (context) => {
    const capability = await fetch(api('video/capabilities'), { headers: auth });
    const encoder = (await capability.json()) as { available: boolean; message: string };
    if (!encoder.available) context.skip(encoder.message);
    const selection = { pageId: snapshot.pages[2].pageId, staticDurationMs: 100 };
    expect(await completeMp4({ ...selection, includeCut: true })).toMatchObject({
      state: 'failed',
      error: expect.stringContaining('GIF'),
    });
    const source = await completeMp4(selection);
    expect(source).toMatchObject({ state: 'completed', result: { report: { audio: false } } });
    const output = source.result?.file;
    if (!output) throw new Error('No output artifact.');
    const probe = process.env.HUANDENG_FFPROBE ?? 'ffprobe';
    const read = await promisify(execFile)(probe, [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_type,codec_name',
      '-of',
      'json',
      output,
    ]);
    expect(JSON.parse(read.stdout).streams).toEqual([{ codec_type: 'video', codec_name: 'h264' }]);
  },
  100000,
);
