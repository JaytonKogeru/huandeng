import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer as createHttp, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer as createHttps } from 'node:https';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { HuandengClient } from './client.ts';
import { type CompanionProxy, createCompanionBoundary } from './companion-boundary.ts';
import { loadCompanionPaintAssets, serveCompanionPaintAsset } from './companion-paint-static.ts';
import { createPairing } from './companion-pairing.ts';
import { type PreviewScope, readSlidePreview } from './companion-preview.ts';
import { paintCanvasSize } from './paint-canvas-size.ts';
import {
  type DeckSnapshot,
  PptdError,
  type Revision,
  type SlideReviewAnnotation,
  type TransactionResult,
} from './types.ts';

type Client = Pick<
  HuandengClient,
  'url' | 'session' | 'request' | 'authorizationHeaders' | 'apply'
>;
type Packet = PreviewScope & {
  schemaVersion: 1;
  operationId: string;
  entries: SlideReviewAnnotation[];
};
type CompanionPaint = {
  read(scope: PreviewScope): Promise<CompanionArt>;
  save(
    scope: PreviewScope,
    body: Record<string, unknown>,
    stillPaired: () => boolean,
  ): Promise<TransactionResult>;
  reference(scope: PreviewScope): ReturnType<typeof readSlidePreview>;
  editorRoot?: string;
};
type CompanionArt = { pageRevision: Revision; artwork: unknown };
const paintPaths = ['/paint/art', '/paint/reference.png'];
const paintFields = new Set([
  'pageRevision',
  'renderRevision',
  'elementId',
  'requestId',
  'png',
  'psd',
]);
const paintJsonMax = 33 * 1024 * 1024;

const publicFiles = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/geometry.js': ['geometry.js', 'text/javascript; charset=utf-8'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
} as const;
const protections = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-resource-policy': 'same-origin',
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; worker-src 'self'; frame-src 'self'; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
function reply(res: ServerResponse, status: number, value: unknown) {
  res
    .writeHead(status, { ...protections, 'content-type': 'application/json; charset=utf-8' })
    .end(JSON.stringify(value));
}
async function readJson(req: IncomingMessage, max: number) {
  if (Number(req.headers['content-length']) > max)
    throw new PptdError('INVALID_REQUEST', 'Request is too large.');
  let size = 0;
  const chunks: Buffer[] = [];
  // Do not destroy the socket before we can send the controlled failure reply.
  for await (const data of req.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.from(data);
    size += bytes.length;
    if (size > max) {
      req.resume();
      throw new PptdError('INVALID_REQUEST', 'Request is too large.');
    }
    chunks.push(bytes);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } catch {
    throw new PptdError('INVALID_REQUEST', 'Invalid JSON.');
  }
}
const matchScope = (left: PreviewScope, right: PreviewScope) =>
  left.deckId === right.deckId &&
  left.pageId === right.pageId &&
  left.pageRevision === right.pageRevision &&
  left.renderRevision === right.renderRevision;
function getPage(snapshot: DeckSnapshot, pageId: string) {
  const page = snapshot.pages.find((item) => item.pageId === pageId && item.state === 'active');
  if (!snapshot.identityPersisted || !snapshot.writable || !page)
    throw new PptdError('TARGET_NOT_FOUND', 'The approved slide or writer is unavailable.');
  return page;
}
async function ingest(
  client: Client,
  snapshot: DeckSnapshot,
  approved: PreviewScope,
  incoming: unknown,
  active: () => boolean,
) {
  const msg = incoming as Packet | undefined;
  if (
    !msg ||
    msg.schemaVersion !== 1 ||
    typeof msg.operationId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(msg.operationId) ||
    !Array.isArray(msg.entries) ||
    msg.entries.length < 1 ||
    msg.entries.length > 64
  )
    throw new PptdError('INVALID_REQUEST', 'Invalid tablet markup packet.');
  if (msg.deckId !== approved.deckId || msg.pageId !== approved.pageId)
    throw new PptdError('TARGET_NOT_FOUND', 'The session does not allow this slide.');
  if (!matchScope(approved, msg))
    throw new PptdError('REVISION_CONFLICT', 'Markup belongs to an older slide revision.');
  const page = getPage(snapshot, approved.pageId);
  const existing = page.metadata.reviewAnnotations ?? [];
  const seen = new Set<string>();
  const known = new Map(existing.map((mark) => [mark.id, mark]));
  const additions: SlideReviewAnnotation[] = [];
  for (const mark of msg.entries) {
    if (
      !mark ||
      typeof mark.id !== 'string' ||
      seen.has(mark.id) ||
      mark.pageRevision !== approved.pageRevision ||
      mark.renderRevision !== approved.renderRevision
    )
      throw new PptdError('INVALID_REQUEST', 'Markup entries must match the approved revision.');
    seen.add(mark.id);
    const old = known.get(mark.id);
    if (old && !isDeepStrictEqual(old, mark))
      throw new PptdError('REVISION_CONFLICT', 'A markup ID already contains different data.');
    if (!old) additions.push(mark);
  }
  if (!active()) return null;
  if (!additions.length) return { operationId: msg.operationId, added: 0 };
  const tx = await client.apply({
    requestId: msg.operationId,
    actor: 'huandeng-companion',
    deckId: approved.deckId,
    expected: {
      metadata: snapshot.metadataRevision,
      pages: { [approved.pageId]: approved.pageRevision },
    },
    operations: [
      {
        op: 'metadata.patch',
        pageId: approved.pageId,
        set: { reviewAnnotations: [...existing, ...additions] },
      },
    ],
  });
  return { operationId: msg.operationId, added: additions.length, receiptId: tx.operationId };
}

export async function startCompanion(
  client: Client,
  requestedPageId: string,
  options: {
    assets: string;
    tls?: { key: Buffer; cert: Buffer };
    writerPollMs?: number;
    initialScope?: PreviewScope;
    paint?: CompanionPaint;
    proxy?: CompanionProxy;
    port?: number;
  },
) {
  const boundary = options.proxy ? createCompanionBoundary(options.proxy) : undefined;
  if (boundary && !options.port)
    throw new Error('A fixed loopback port is required for proxy use.');
  if (
    options.port !== undefined &&
    (!Number.isInteger(options.port) || options.port < 1024 || options.port > 65535)
  )
    throw new Error('Invalid loopback port.');
  const initial = await client.session();
  const fixed = getPage(initial, requestedPageId);
  if (
    options.initialScope &&
    !matchScope(options.initialScope, {
      deckId: initial.deckId,
      pageId: fixed.pageId,
      pageRevision: fixed.pageRevision,
      renderRevision: fixed.renderRevision,
    })
  )
    throw new PptdError(
      'REVISION_CONFLICT',
      'The approved slide changed before Companion started.',
    );
  const pairing = createPairing();
  const paintReceipts = new Map<string, { fingerprint: string; transaction: TransactionResult }>();
  const assets = new Map<string, Buffer>();
  for (const [file] of Object.values(publicFiles)) {
    if (!assets.has(file)) assets.set(file, await fs.readFile(path.join(options.assets, file)));
  }
  const paintAssets = await loadCompanionPaintAssets(options.paint?.editorRoot);
  let origin = '',
    closing = false;
  let done!: () => void;
  const closed = new Promise<void>((resolve) => {
    done = resolve;
  });
  let timer: ReturnType<typeof setInterval> | undefined;
  const refresh = async () => {
    const snapshot = await client.session();
    if (snapshot.deckId !== initial.deckId || snapshot.epoch !== initial.epoch)
      throw new PptdError('TARGET_NOT_FOUND', 'The approved desktop writer changed.');
    const page = getPage(snapshot, fixed.pageId);
    const scope = {
      deckId: initial.deckId,
      pageId: fixed.pageId,
      pageRevision: page.pageRevision,
      renderRevision: page.renderRevision,
    };
    return { snapshot, scope, page };
  };
  const handler = async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (closing || !origin) return reply(res, 403, { code: 'LOCAL_ONLY' });
      const browserOrigin = boundary?.browserOrigin ?? origin;
      if (
        boundary
          ? !boundary.accept(req.method, req.headers)
          : req.headers.host !== new URL(origin).host
      )
        return reply(res, 403, { code: 'COMPANION_BOUNDARY' });
      const target = req.url ?? '/';
      if (!target.startsWith('/') || target.startsWith('//'))
        return reply(res, 403, { code: 'COMPANION_BOUNDARY' });
      const url = new URL(target, browserOrigin);
      if (url.origin !== browserOrigin) return reply(res, 403, { code: 'LOCAL_ONLY' });
      if (['code', 'token', 'sessionToken'].some((key) => url.searchParams.has(key)))
        return reply(res, 400, { code: 'SECRET_IN_URL' });
      if (
        !boundary &&
        ((req.headers.origin && req.headers.origin !== origin) ||
          (req.method === 'POST' && req.headers.origin !== origin))
      )
        return reply(res, 403, { code: 'ORIGIN_MISMATCH' });

      const active = () => {
        const grant = pairing.active(req.headers.authorization);
        return grant?.scope.deckId === initial.deckId && grant.scope.pageId === fixed.pageId
          ? grant
          : null;
      };
      if (req.method === 'GET' && Object.hasOwn(publicFiles, url.pathname)) {
        const [file, type] = publicFiles[url.pathname as keyof typeof publicFiles];
        res.writeHead(200, { ...protections, 'content-type': type }).end(assets.get(file));
        return;
      }
      if (url.pathname === '/pair' && req.method === 'POST') {
        if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type'] ?? ''))
          return reply(res, 415, { code: 'JSON_REQUIRED' });
        const body = (await readJson(req, 256)) as { code?: string } | null;
        if (!pairing.eligible(body?.code)) return reply(res, 401, { code: 'PAIRING_INVALID' });
        const { scope } = await refresh();
        const grant = pairing.exchange(body?.code, scope);
        return reply(res, grant ? 200 : 401, grant ?? { code: 'PAIRING_INVALID' });
      }
      if (req.method === 'GET' && serveCompanionPaintAsset(req, res, paintAssets)) return;
      if (
        !['/scope.json', '/sync', '/preview.png', '/unpair'].includes(url.pathname) &&
        !(options.paint && paintPaths.includes(url.pathname))
      )
        return reply(res, 404, { code: 'NOT_FOUND' });
      if (!active()) return reply(res, 401, { code: 'PAIRING_REQUIRED' });
      if (options.paint && paintPaths.includes(url.pathname)) {
        const paint = options.paint;
        if (url.pathname === '/paint/art' && req.method === 'POST') {
          if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type'] ?? ''))
            return reply(res, 415, { code: 'JSON_REQUIRED' });
          const body = (await readJson(req, paintJsonMax)) as Record<string, unknown> | null;
          if (
            !body ||
            typeof body !== 'object' ||
            Array.isArray(body) ||
            Object.keys(body).some((key) => !paintFields.has(key)) ||
            typeof body.requestId !== 'string' ||
            !/^[A-Za-z0-9_.-]{1,128}$/.test(body.requestId)
          )
            return reply(res, 400, { code: 'INVALID_REQUEST' });
          const grant = active();
          if (!grant) return reply(res, 401, { code: 'PAIRING_REQUIRED' });
          const cacheKey = grant.id + ':' + body.requestId;
          const fingerprint = createHash('sha256')
            .update(
              JSON.stringify([
                body.pageRevision,
                body.renderRevision,
                body.elementId,
                body.png,
                body.psd,
              ]),
            )
            .digest('hex');
          const cached = paintReceipts.get(cacheKey);
          if (cached && cached.fingerprint !== fingerprint)
            return reply(res, 409, { code: 'REQUEST_ID_REUSE' });
          const { scope } = await refresh();
          if (!active()) return reply(res, 401, { code: 'PAIRING_REQUIRED' });
          if (
            !cached &&
            (body.pageRevision !== scope.pageRevision ||
              body.renderRevision !== scope.renderRevision)
          )
            return reply(res, 409, { code: 'REVISION_CONFLICT' });
          const transaction =
            cached?.transaction ?? (await paint.save(scope, body, () => !!active()));
          if (!cached) {
            if (paintReceipts.size >= 8) paintReceipts.delete(paintReceipts.keys().next().value!);
            paintReceipts.set(cacheKey, { fingerprint, transaction });
          }

          if (!active()) return reply(res, 401, { code: 'PAIRING_REQUIRED' });
          const current = await refresh();
          if (!active()) return reply(res, 401, { code: 'PAIRING_REQUIRED' });
          const renderRevision =
            transaction.newRevisions.pages[scope.pageId] === current.scope.pageRevision ||
            (transaction.noOp &&
              body.pageRevision === current.scope.pageRevision &&
              body.renderRevision === current.scope.renderRevision)
              ? current.scope.renderRevision
              : undefined;
          return reply(res, 200, { ...transaction, ...(renderRevision ? { renderRevision } : {}) });
        }
        if (req.method === 'GET') {
          if ([...url.searchParams.keys()].sort().join(',') !== 'pageRevision,renderRevision')
            return reply(res, 400, { code: 'INVALID_REQUEST' });
          const { scope, snapshot } = await refresh();
          if (
            url.searchParams.get('pageRevision') !== scope.pageRevision ||
            url.searchParams.get('renderRevision') !== scope.renderRevision
          )
            return reply(res, 409, { code: 'REVISION_CONFLICT' });
          if (url.pathname === '/paint/art') {
            const art = await paint.read(scope);
            const latest = (await refresh()).scope;
            if (!matchScope(scope, latest) || art.pageRevision !== scope.pageRevision)
              return reply(res, 409, { code: 'REVISION_CONFLICT' });
            return active()
              ? reply(res, 200, {
                  ...art,
                  renderRevision: scope.renderRevision,
                  size: paintCanvasSize(snapshot.size),
                })
              : reply(res, 401, { code: 'PAIRING_REQUIRED' });
          }
          const output = await paint.reference(scope);
          if (!matchScope(scope, (await refresh()).scope))
            return reply(res, 409, { code: 'REVISION_CONFLICT' });
          if (!active()) return reply(res, 401, { code: 'PAIRING_REQUIRED' });
          res
            .writeHead(200, {
              ...protections,
              'content-type': 'image/png',
              etag: '"' + output.sha256 + '"',
            })
            .end(output.png);
          return;
        }
        return reply(res, 404, { code: 'NOT_FOUND' });
      }

      if (url.pathname === '/unpair' && req.method === 'POST') {
        pairing.revoke(active()!.id);
        return reply(res, 200, { revoked: true });
      }
      if (url.pathname === '/scope.json' && req.method === 'GET') {
        const { scope } = await refresh();
        return active()
          ? reply(res, 200, {
              schemaVersion: 1,
              ...scope,
              ...(options.paint && paintAssets.size ? { paint: true } : {}),
            })
          : reply(res, 401, { code: 'PAIRING_REQUIRED' });
      }
      if (url.pathname === '/sync' && req.method === 'POST') {
        if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type'] ?? ''))
          return reply(res, 415, { code: 'JSON_REQUIRED' });
        const body = await readJson(req, 96 * 1024);
        const { snapshot, scope } = await refresh();
        const result = await ingest(client, snapshot, scope, body, () => !!active());
        return result && active()
          ? reply(res, 200, result)
          : reply(res, 401, { code: 'PAIRING_REQUIRED' });
      }
      if ((url.pathname === '/sync' || url.pathname === '/preview.png') && req.method === 'GET') {
        const { scope, page } = await refresh();
        if (
          url.pathname === '/sync' &&
          (url.searchParams.get('deckId') !== scope.deckId ||
            url.searchParams.get('pageId') !== scope.pageId)
        )
          return reply(res, 403, { code: 'TARGET_NOT_ALLOWED' });
        if (
          url.searchParams.get('pageRevision') !== scope.pageRevision ||
          url.searchParams.get('renderRevision') !== scope.renderRevision
        )
          return reply(res, 409, { code: 'REVISION_CONFLICT' });
        if (url.pathname === '/sync') {
          const entries = (page.metadata.reviewAnnotations ?? []).filter(
            (mark) =>
              mark.pageRevision === scope.pageRevision &&
              mark.renderRevision === scope.renderRevision,
          );
          return active()
            ? reply(res, 200, {
                entries,
                pageRevision: scope.pageRevision,
                renderRevision: scope.renderRevision,
              })
            : reply(res, 401, { code: 'PAIRING_REQUIRED' });
        }
        const output = await readSlidePreview(client, scope);
        const current = await refresh();
        if (!matchScope(current.scope, scope))
          return reply(res, 409, { code: 'REVISION_CONFLICT' });
        if (!active()) return reply(res, 401, { code: 'PAIRING_REQUIRED' });
        res
          .writeHead(200, {
            ...protections,
            'content-type': 'image/png',
            etag: '"' + output.sha256 + '"',
          })
          .end(output.png);
        return;
      }
      return reply(res, 404, { code: 'NOT_FOUND' });
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      if (error instanceof PptdError && error.details.reason === 'EXPORT_BUSY' && !res.headersSent)
        return reply(res, 503, { code: 'PREVIEW_BUSY' });
      const status =
        code === 'REVISION_CONFLICT'
          ? 409
          : code === 'TARGET_NOT_FOUND'
            ? 403
            : code === 'INVALID_REQUEST'
              ? 400
              : 503;
      if (!res.headersSent)
        reply(res, status, { code: status === 503 ? 'COMPANION_UNAVAILABLE' : code });
    }
  };
  const server = options.tls
    ? createHttps({ ...options.tls, minVersion: 'TLSv1.2' }, handler)
    : createHttp(handler);
  server.requestTimeout = 15000;
  server.headersTimeout = 10000;
  const stop = () => {
    if (!closing) {
      closing = true;
      pairing.revoke();
      if (timer) clearInterval(timer);
      server.close(() => done());
      server.closeAllConnections();
    }
    return closed;
  };
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  origin =
    (options.tls ? 'https' : 'http') + '://127.0.0.1:' + (server.address() as AddressInfo).port;
  let polling = false;
  timer = setInterval(() => {
    if (polling) return;
    polling = true;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const timeLimit = new Promise<never>((_, reject) => {
      deadline = setTimeout(() => reject(new Error('Companion writer timeout.')), 5000);
    });
    void Promise.race([refresh(), timeLimit])
      .catch(() => stop())
      .finally(() => {
        if (deadline) clearTimeout(deadline);
        polling = false;
      });
  }, options.writerPollMs ?? 2000);
  return {
    origin: boundary?.browserOrigin ?? origin,
    relayOrigin: origin,
    scope: { deckId: initial.deckId, pageId: fixed.pageId },
    closed,
    stop,
    issue: async (expected?: PreviewScope) => {
      if (closing) throw new Error('Companion is stopped.');
      const { scope } = await refresh();
      if (closing) throw new Error('Companion is stopped.');
      if (expected && !matchScope(expected, scope))
        throw new PptdError('REVISION_CONFLICT', 'The approved slide changed before pairing.');
      return pairing.issue(scope);
    },
    revoke: () => pairing.revoke(),
    activeCount: () => pairing.activeCount(),
  };
}
