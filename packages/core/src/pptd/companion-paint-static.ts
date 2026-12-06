import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

const shellFiles = new Set([
  'index.html',
  'help.html',
  'embed.js',
  'paint-frame.js',
  'paint-inspector.css',
  'huandeng-paint.svg',
]);
const assetType: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};
// Parcel emits content-hashed runtime chunks, bundled images and fonts. No other
// paths or file classes are admitted from this dedicated installed asset tree.
const bundledAsset = /^[a-z0-9_-]+\.[0-9a-f]{8}\.(js|css|svg|png|gif|jpg|webp|woff2?|ttf)$/i;
const maxAssetSize = 8 * 1024 * 1024;
const maxPaintSize = 24 * 1024 * 1024;
const paintHeaders = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' blob:; worker-src 'self' blob:; connect-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
};

type PaintAsset = { body: Buffer; type: string };
export type CompanionPaintAssets = ReadonlyMap<string, PaintAsset>;

export async function loadCompanionPaintAssets(
  editorRoot: string | undefined,
): Promise<CompanionPaintAssets> {
  if (!editorRoot) return new Map();
  const files = new Map<string, PaintAsset>();
  try {
    const paintDir = path.join(await fs.realpath(editorRoot), 'paint');
    if (!(await fs.lstat(paintDir)).isDirectory() || (await fs.realpath(paintDir)) !== paintDir)
      return new Map();
    let total = 0;
    for (const entry of await fs.readdir(paintDir, { withFileTypes: true })) {
      const name = entry.name;
      if (!entry.isFile() || (!shellFiles.has(name) && !bundledAsset.test(name))) continue;
      const file = path.join(paintDir, name);
      const stat = await fs.lstat(file);
      if (!stat.isFile() || (await fs.realpath(file)) !== file) continue;
      if (stat.size > maxAssetSize || total + stat.size > maxPaintSize) return new Map();
      const body = await fs.readFile(file);
      total += body.length;
      if (body.length > maxAssetSize || total > maxPaintSize) return new Map();
      files.set('/paint/' + name, { body, type: assetType[path.extname(name).toLowerCase()] });
    }
  } catch {
    return new Map(); // Static paint is optional; markup and pairing remain available.
  }
  const index = files.get('/paint/index.html');
  if (!index || !files.has('/paint/embed.js') || !files.has('/paint/paint-frame.js'))
    return new Map();
  files.set('/paint', index);
  files.set('/paint/', index);
  return files;
}

export function serveCompanionPaintAsset(
  req: IncomingMessage,
  res: ServerResponse,
  assets: CompanionPaintAssets,
): boolean {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  // Match the request target exactly. No URL decoding, path traversal, file lookup,
  // snapshots or user data on this per-request path.
  const asset = assets.get((req.url ?? '').split('?', 1)[0]);
  if (!asset) return false;
  res
    .writeHead(200, {
      ...paintHeaders,
      'content-type': asset.type,
      'content-length': asset.body.length,
    })
    .end(req.method === 'HEAD' ? undefined : asset.body);
  return true;
}
