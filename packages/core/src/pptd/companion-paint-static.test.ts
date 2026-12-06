import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { loadCompanionPaintAssets, serveCompanionPaintAsset } from './companion-paint-static';

it('serves only preloaded paint paths under a same-origin paint policy', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hd-paint-public-'));
  try {
    const paint = path.join(root, 'paint');
    await fs.mkdir(paint);
    await fs.mkdir(path.join(paint, 'private'));
    await Promise.all(
      [
        'index.html',
        'embed.js',
        'paint-frame.js',
        'chunk.a1b2c3d4.js',
        'notes.js',
        'deck.pptd',
      ].map((name) => fs.writeFile(path.join(paint, name), name)),
    );
    await fs.writeFile(path.join(root, 'account.json'), 'not an asset');
    await fs.writeFile(path.join(paint, 'private', 'thing.fa1eca5e.js'), 'nested');
    const assets = await loadCompanionPaintAssets(root);
    const response = { writeHead: vi.fn(), end: vi.fn() };
    response.writeHead.mockReturnValue(response);
    const request = (method: string, url: string) =>
      serveCompanionPaintAsset(
        { method, url } as IncomingMessage,
        response as unknown as ServerResponse,
        assets,
      );

    for (const url of [
      '/paint/notes.js',
      '/paint/deck.pptd',
      '/paint/private/thing.fa1eca5e.js',
      '/paint/../account.json',
      '/paint/%2e%2e/account.json',
      '/paint//embed.js',
      '/paint/%65mbed.js',
    ])
      expect(request('GET', url)).toBe(false);
    expect(request('POST', '/paint/')).toBe(false);
    expect(response.writeHead).not.toHaveBeenCalled();

    expect(request('HEAD', '/paint/')).toBe(true);
    expect(response.writeHead).toHaveBeenCalledWith(
      200,
      expect.objectContaining({
        'content-type': 'text/html; charset=utf-8',
        'content-length': 10,
        'content-security-policy': expect.stringContaining("frame-ancestors 'self'"),
      }),
    );
    expect(response.end).toHaveBeenLastCalledWith(undefined);

    // The request handler always uses the manifest, even if the file changes later.
    await fs.writeFile(path.join(paint, 'chunk.a1b2c3d4.js'), 'changed');
    expect(request('GET', '/paint/chunk.a1b2c3d4.js?version=test')).toBe(true);
    expect(response.end).toHaveBeenLastCalledWith(Buffer.from('chunk.a1b2c3d4.js'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
