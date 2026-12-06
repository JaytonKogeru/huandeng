import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { readSessionDiscovery } from './client';
import { PNG_FIXTURE } from './fixtures.test-utils';
import { projectTestDirectory } from './project-directory.test-utils';
import { createPptdStaticServer } from './static-server';

it('round-trips one revision-scoped PSD/PNG group through UI-only save, replace, retry and undo', async () => {
  const scratch = await projectTestDirectory('raster-route-');
  const root = path.join(scratch, 'project'),
    clientRoot = path.join(scratch, 'client');
  await fs.mkdir(path.join(root, 'pages'), { recursive: true });
  await fs.mkdir(clientRoot);
  const entry = path.join(root, 'deck.pptd'),
    entryText = 'title: Paint QA\nsize: [960,540]\npages: [pages/a.page, pages/b.page]\n';
  const native = {
    elementId: 'native',
    elementType: 'text',
    bounds: [30, 30, 200, 50],
    content: { text: 'Native remains', fontSize: 24 },
  };
  const oldPage = JSON.stringify({ elements: [native] });
  await fs.writeFile(entry, entryText);
  await fs.writeFile(path.join(root, 'pages/a.page'), oldPage);
  await fs.writeFile(path.join(root, 'pages/b.page'), oldPage);
  await fs.writeFile(path.join(clientRoot, 'huandeng.html'), '<!doctype html>');
  vi.stubEnv('HUANDENG_DECK', entry);
  vi.stubEnv('HUANDENG_RUNTIME_DIR', path.join(scratch, 'runtime'));
  vi.stubEnv('HUANDENG_READ_ONLY', '0');
  const server = await createPptdStaticServer({ port: 0, clientRoot });
  try {
    const pathBase = server.url + '/__pptd';
    const keys = await readSessionDiscovery({ entry, url: server.url });
    const ui = await (
      await fetch(pathBase + '/auth/ui', {
        method: 'POST',
        headers: { 'x-huandeng-launcher': keys.launcherToken },
      })
    ).json();
    const req = (route: string, body?: unknown, token = ui.token) =>
      fetch(pathBase + route, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-huandeng-token': token, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
    const snapshot = await (await req('/session')).json(),
      [page, sibling] = snapshot.pages;
    const route = '/raster-art?pageId=' + page.pageId;
    expect(await (await req(route)).json()).toEqual({
      pageRevision: page.pageRevision,
      artwork: null,
    });
    expect((await req(route, undefined, keys.agentToken)).status).toBe(403);
    expect((await req('/raster-art', { pageId: page.pageId }, keys.agentToken)).status).toBe(403);
    const png = Buffer.from(PNG_FIXTURE),
      width = png.readUInt32BE(16),
      height = png.readUInt32BE(20),
      psd = Buffer.alloc(40 + width * height * 3);
    psd.write('8BPS');
    psd.writeUInt16BE(1, 4);
    psd.writeUInt16BE(3, 12);
    psd.writeUInt32BE(height, 14);
    psd.writeUInt32BE(width, 18);
    psd.writeUInt16BE(8, 22);
    psd.writeUInt16BE(3, 24);
    const raw = {
      requestId: randomUUID(),
      originClientId: randomUUID(),
      pageId: page.pageId,
      pageRevision: page.pageRevision,
      png: png.toString('base64'),
      psd: psd.toString('base64'),
    };
    expect((await req('/raster-art', { ...raw, elementId: 'native' })).ok).toBe(false);
    expect((await req('/raster-art', { ...raw, psd: 'bm90LWEtcHNk' })).ok).toBe(false);
    const addRes = await req('/raster-art', raw);
    expect(addRes.ok, await addRes.clone().text()).toBe(true);
    const add = await addRes.json(),
      same = await (await req('/raster-art', raw)).json();
    expect(same.operationId).toBe(add.operationId);
    expect((await req('/raster-art', { ...raw, png: raw.png + 'AA' })).ok).toBe(false);
    const oldArt = await (await req(route)).json();
    expect(oldArt.artwork.psd).toBe(raw.psd);
    expect(
      (await req('/raster-art?pageId=' + sibling.pageId + '&elementId=' + oldArt.artwork.elementId))
        .ok,
    ).toBe(false);
    // Whole slide duplication should share immutable asset bytes yet branch independently.
    const transaction = async (operations: unknown[]) => {
      const current = await (await req('/session')).json();
      return req('/transactions', {
        requestId: randomUUID(),
        actor: 'raster-reuse-test',
        deckId: current.deckId,
        expected: {
          pages: Object.fromEntries(
            current.pages.map((item: { pageId: string; pageRevision: string }) => [
              item.pageId,
              item.pageRevision,
            ]),
          ),
          manifest: current.manifestRevision,
          metadata: current.metadataRevision,
        },
        operations,
      });
    };
    const duplication = await transaction([{ op: 'page.duplicate', pageId: page.pageId }]);
    expect(duplication.ok, await duplication.clone().text()).toBe(true);
    const duplicate = (await duplication.json()).createdPages[0];
    const duplicateRoute = '/raster-art?pageId=' + duplicate.pageId;
    const copiedArt = await (await req(duplicateRoute)).json();
    expect(copiedArt.artwork.elementId).not.toBe(oldArt.artwork.elementId);
    expect(copiedArt.artwork.sourceArtifact).toEqual(oldArt.artwork.sourceArtifact);
    expect(copiedArt.artwork.psd).toBe(oldArt.artwork.psd);
    const altered = Buffer.from(psd);
    altered[altered.length - 1] = 127;
    const editedSibling = await req('/raster-art', {
      ...raw,
      requestId: randomUUID(),
      pageId: duplicate.pageId,
      pageRevision: copiedArt.pageRevision,
      elementId: copiedArt.artwork.elementId,
      psd: altered.toString('base64'),
    });
    expect(editedSibling.ok, await editedSibling.clone().text()).toBe(true);
    expect((await (await req(route)).json()).artwork).toEqual(oldArt.artwork);
    expect((await (await req(duplicateRoute)).json()).artwork.psd).toBe(altered.toString('base64'));

    // The same element.add is used by rich paste/duplicate. Reject a second valid paint object.
    const beforePoison = await (await req('/session')).json();
    const sourceElement = beforePoison.pages
      .find((item: { pageId: string }) => item.pageId === page.pageId)
      .data.elements.find(
        (item: { elementId: string }) => item.elementId === oldArt.artwork.elementId,
      );
    const attempt = await transaction([
      {
        op: 'element.add',
        pageId: page.pageId,
        element: { ...sourceElement, elementId: 'second-paint' },
      },
    ]);
    const paintAfterAttempt = await req(route);
    console.log(
      'Raster clone branch verified; duplicate-add response',
      attempt.status,
      'normal reopen',
      paintAfterAttempt.status,
    );
    expect(attempt.ok, await attempt.clone().text()).toBe(false);
    expect(paintAfterAttempt.ok).toBe(true);
    expect((await paintAfterAttempt.json()).artwork).toEqual(oldArt.artwork);
    const stale = { ...raw, requestId: randomUUID(), elementId: oldArt.artwork.elementId };
    expect((await req('/raster-art', stale)).status).toBe(409);
    psd[psd.length - 1] = 33;
    const update = { ...stale, pageRevision: oldArt.pageRevision, psd: psd.toString('base64') };
    const res = await req('/raster-art', update);
    expect(res.ok, await res.clone().text()).toBe(true);
    const change = await res.json();
    expect((await (await req(route)).json()).artwork.psd).toBe(update.psd);
    expect((await req('/undo', { operationId: change.operationId })).ok).toBe(true);
    expect((await (await req(route)).json()).artwork.psd).toBe(raw.psd);
    const after = await (await req('/session')).json();
    expect(after.pages[0].data.elements[0]).toEqual(native);
    expect(await fs.readFile(path.join(root, 'pages/b.page'), 'utf8')).toBe(oldPage);
  } finally {
    await server.close();
    vi.unstubAllEnvs();
  }
}, 15000);
