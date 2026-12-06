import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { readSessionDiscovery } from './client';
import { PNG_FIXTURE } from './fixtures.test-utils';
import { projectTestDirectory } from './project-directory.test-utils';
import { createPptdStaticServer } from './static-server';

it('requires the paired desktop slide and preserves an editable PSD through the real writer', async () => {
  const dir = await projectTestDirectory('companion-paint-');
  const root = path.join(dir, 'project'),
    clientRoot = path.join(dir, 'client'),
    entry = path.join(root, 'deck.pptd');
  await fs.mkdir(path.join(root, 'pages'), { recursive: true });
  await fs.mkdir(path.join(clientRoot, 'companion'), { recursive: true });
  await Promise.all(
    ['index.html', 'app.js', 'geometry.js', 'sw.js'].map((file) =>
      fs.writeFile(path.join(clientRoot, 'companion', file), 'synthetic fixture'),
    ),
  );
  await fs.writeFile(path.join(clientRoot, 'huandeng.html'), '<!doctype html>');
  await fs.writeFile(
    entry,
    'title: Tablet raster proof\nsize: [960,540]\npages: [pages/one.page,pages/two.page]\n',
  );
  const source = JSON.stringify({
    elements: [
      {
        elementId: 'heading',
        elementType: 'text',
        bounds: [65, 50, 620, 80],
        content: { text: 'Native title stays intact', fontSize: 30 },
      },
    ],
  });
  const first = path.join(root, 'pages/one.page'),
    sibling = path.join(root, 'pages/two.page');
  await fs.writeFile(first, source);
  await fs.writeFile(sibling, source);
  vi.stubEnv('HUANDENG_DESKTOP_HOST', '1');
  vi.stubEnv('HUANDENG_DECK', entry);
  vi.stubEnv('HUANDENG_RUNTIME_DIR', path.join(dir, 'runtime'));
  vi.stubEnv('HUANDENG_READ_ONLY', '0');
  vi.stubEnv('HUANDENG_COMPANION_PRIVATE_PROFILE', '');
  const desktop = await createPptdStaticServer({ port: 0, clientRoot });
  try {
    const { launcherToken, agentToken } = await readSessionDiscovery({ entry, url: desktop.url });
    const auth = await fetch(desktop.url + '/__pptd/auth/ui', {
      method: 'POST',
      headers: { 'x-huandeng-launcher': launcherToken },
    });
    const { token } = await auth.json();
    const desktopCall = (route: string, body?: unknown, secret = token) =>
      fetch(desktop.url + '/__pptd' + route, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-huandeng-token': secret, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
    const snap = await (await desktopCall('/session')).json();
    const { pageId, pageRevision, renderRevision } = snap.pages[0];
    const scope = { deckId: snap.deckId, pageId, pageRevision, renderRevision };
    expect((await desktopCall('/companion/start', scope, agentToken)).status).toBe(403);
    const start = await desktopCall('/companion/start', scope);
    expect(start.status).toBe(200);
    const { origin, code } = await start.json();
    const via = (route: string, body?: unknown, secret?: string, from = origin) =>
      fetch(origin + route, {
        method: body ? 'POST' : 'GET',
        headers: {
          'content-type': 'application/json',
          ...(secret ? { authorization: 'Bearer ' + secret } : {}),
          ...(body ? { origin: from } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    const q = '/paint/art?' + new URLSearchParams({ pageRevision, renderRevision });
    expect((await via(q)).status).toBe(401);
    const pair = await via('/pair', { code });
    expect(pair.status).toBe(200);
    const { sessionToken } = await pair.json();
    expect(await (await via(q, undefined, sessionToken)).json()).toEqual({
      pageRevision,
      renderRevision,
      artwork: null,
      size: [960, 540],
    });
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAA8AAAAIcAQAAAAARJvrWAAAAVklEQVR42u3BMQEAAADCoPVPbQhfoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHgN/zwAAdmgfLwAAAAASUVORK5CYII=',
      'base64',
    );
    const width = png.readUInt32BE(16),
      height = png.readUInt32BE(20),
      psd = Buffer.alloc(40 + width * height * 3);
    psd.write('8BPS');
    psd.writeUInt16BE(1, 4);
    psd.writeUInt16BE(3, 12);
    psd.writeUInt32BE(height, 14);
    psd.writeUInt32BE(width, 18);
    psd.writeUInt16BE(8, 22);
    psd.writeUInt16BE(3, 24);
    const packet = {
      requestId: randomUUID(),
      pageRevision,
      renderRevision,
      png: png.toString('base64'),
      psd: psd.toString('base64'),
    };
    expect((await via('/paint/art', packet, sessionToken, 'http://127.0.0.1:1')).status).toBe(403);
    expect(
      (await via('/paint/art', { ...packet, pageId: snap.pages[1].pageId }, sessionToken)).status,
    ).toBe(400);
    const onePixelPsd = Buffer.from(psd.subarray(0, 43));
    onePixelPsd.writeUInt32BE(1, 14);
    onePixelPsd.writeUInt32BE(1, 18);
    const wrongSize = await via(
      '/paint/art',
      {
        ...packet,
        requestId: randomUUID(),
        png: Buffer.from(PNG_FIXTURE).toString('base64'),
        psd: onePixelPsd.toString('base64'),
      },
      sessionToken,
    );
    expect(wrongSize.status).toBe(400);
    expect(await fs.readFile(first, 'utf8')).toBe(source);
    const saved = await via('/paint/art', packet, sessionToken);
    const result = await saved.json();
    expect(saved.status, result.message).toBe(200);
    expect(result.changedPages).toEqual([pageId]);
    const retry = await via('/paint/art', packet, sessionToken);
    expect(retry.status).toBe(200);
    expect((await retry.json()).operationId).toBe(result.operationId);
    expect((await via('/paint/art', { ...packet, psd: 'wrong' }, sessionToken)).status).toBe(409);
    expect(result.newRevisions.pages[pageId]).not.toBe(pageRevision);
    expect(result.renderRevision).toMatch(/^sha256:/);
    const updated =
      '/paint/art?' +
      new URLSearchParams({
        pageRevision: result.newRevisions.pages[pageId],
        renderRevision: result.renderRevision,
      });
    const art = await via(updated, undefined, sessionToken);
    expect(art.status).toBe(200);
    expect(art.headers.get('cache-control')).toBe('no-store');
    expect((await art.json()).artwork.psd).toBe(packet.psd);
    expect((await via(q, undefined, sessionToken)).status).toBe(409);
    expect(
      (await via('/paint/art', { ...packet, requestId: randomUUID() }, sessionToken)).status,
    ).toBe(409);
    expect(JSON.parse(await fs.readFile(first, 'utf8')).elements[0]).toEqual(
      JSON.parse(source).elements[0],
    );
    expect(await fs.readFile(sibling, 'utf8')).toBe(source);
    await via('/unpair', {}, sessionToken);
    expect((await via(updated, undefined, sessionToken)).status).toBe(401);
    expect((await via('/paint/art', packet, sessionToken)).status).toBe(401);
  } finally {
    await desktop.close();
    vi.unstubAllEnvs();
    await fs.rm(dir, { recursive: true, force: true });
  }
}, 25000);
