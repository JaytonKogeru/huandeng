import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { ProjectActivity } from '../../pptd/activity.ts';
import { importImage } from '../../pptd/asset-import.ts';
import { type AssetLibraryOptions, readAssetLibrary } from '../../pptd/asset-library.ts';
import { AssetPreviewManager } from '../../pptd/asset-preview.ts';
import { planAuthoringAction } from '../../pptd/authoring-actions';
import { HuandengClient, runtimeRoot, type SessionDiscovery } from '../../pptd/client.ts';
import { startCompanion } from '../../pptd/companion.ts';
import { readCompanionDesktopProfile } from '../../pptd/companion-desktop-profile.ts';
import { readSlidePreviewReceipt } from '../../pptd/companion-preview.ts';
import type { DesignAuditOptions } from '../../pptd/design-audit.ts';
import { readSlideDesignAudit } from '../../pptd/design-audit-assets.ts';
import { EditorControl } from '../../pptd/editor-control';
import { validateEditorControlCommand } from '../../pptd/editor-control-contract';
import { readProjectAsset } from '../../pptd/export-environment.ts';
import { functionalCapabilities } from '../../pptd/functional-capabilities';
import { convertMp4ToGif } from '../../pptd/gif-conversion';
import {
  checkpoint,
  recordCheckpoint,
  recordCheckpointMetadataInitialization,
  registerCheckpointRoot,
} from '../../pptd/git.ts';
import { json, readBody } from '../../pptd/http.ts';
import {
  LiveDrawingSession,
  liveDrawingElements,
  readLiveDrawingWrite,
} from '../../pptd/live-drawing';
import { recognizeLocalFigure } from '../../pptd/local-figure-tool.ts';
import { presentationSnapshot } from '../../pptd/presentation-snapshot.ts';
import { readProjectFileImage, readProjectFilePreview } from '../../pptd/project-file-preview.ts';
import { readStoryBriefing } from '../../pptd/project-insights.ts';
import { readProjectModel, resolvePresentation } from '../../pptd/project-model.ts';
import { readProjectTree } from '../../pptd/project-tree.ts';
import { ProposalInbox } from '../../pptd/proposal-inbox.ts';
import { readRasterArt, saveRasterArt } from '../../pptd/raster-art.ts';
import { parseRenderScope } from '../../pptd/render-scope.ts';
import { ExportManager } from '../../pptd/runtime-export.ts';
import { SelectionLeases } from '../../pptd/selection-leases';
import { type ResourceRequest, SessionAuthority } from '../../pptd/session-authority.ts';
import { discoveryPath } from '../../pptd/session-files.cjs';
import type { SnapshotCursor } from '../../pptd/snapshot-delta.ts';
import { openPptdStore } from '../../pptd/store.ts';
import { recordStory, type StoryRecordRequest } from '../../pptd/story.ts';
import {
  type CreatePageCheckpointRequest,
  type CreateProjectCheckpointsRequest,
  PptdError,
  type TransactionRequest,
} from '../../pptd/types.ts';
import { importVideo } from '../../pptd/video-import';
import type { VideoExportOptions } from '../../pptd/video-plan.ts';
import type { ApiContext } from './context.ts';

export interface PptdRouteHost {
  desktopCompanionAssets?: string;
  middlewares: {
    use(handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => unknown): unknown;
  };
  watcher: {
    add(root: string): unknown;
    on(event: 'all', listener: (event: string, file: string) => void): unknown;
    off(event: 'all', listener: (event: string, file: string) => void): unknown;
  };
  httpServer?: {
    address(): AddressInfo | string | null;
    once(event: string, listener: (...args: unknown[]) => void): unknown;
  } | null;
  config: { logger: { error(message: string): void } };
}

const shutdowns = new WeakMap<PptdRouteHost['middlewares'], () => Promise<void>>();

export async function closePptdServer(server: PptdRouteHost) {
  await shutdowns.get(server.middlewares)?.();
}

function expectedExportVersion(value: unknown): string | null | undefined {
  if (value !== undefined && value !== null && typeof value !== 'string')
    throw new PptdError('INVALID_REQUEST', 'expectedVersionId must be a string or null.');
  return value;
}

export async function registerPptdRoutes(server: PptdRouteHost, _ctx?: ApiContext) {
  const entry = process.env.HUANDENG_DECK;
  if (!entry) return;
  const canonicalEntry = await fs.realpath(entry);
  const root = path.dirname(canonicalEntry);
  await registerCheckpointRoot(root);
  const store = await openPptdStore({
    entryPath: entry,
    stateDir: path.join(
      runtimeRoot(),
      'documents',
      createHash('sha256')
        .update(process.platform === 'win32' ? root.toLowerCase() : root)
        .digest('hex'),
    ),
    readOnly: process.env.HUANDENG_READ_ONLY === '1',
  });
  const initial = store.getSnapshot();
  const capabilities = [
    'live-drawing',
    'proposals',
    'selection-leases',
    'close-guard',
    'agent-functional-parity',
    'editor-control',
    'authoring-actions',
    ...(server.desktopCompanionAssets ? ['tablet-companion'] : []),
  ];
  const activity = await ProjectActivity.open(
    path.join(
      runtimeRoot(),
      'activity',
      `${createHash('sha256')
        .update(process.platform === 'win32' ? root.toLowerCase() : root)
        .digest('hex')}.json`,
    ),
    initial.deckId,
    initial.epoch,
  );
  if (initial.writable && initial.identityPersisted)
    recordCheckpointMetadataInitialization(root, initial);
  const authority = new SessionAuthority(initial.epoch);
  const editorControl = new EditorControl(
    initial.deckId,
    initial.epoch,
    validateEditorControlCommand,
  );
  const proposals = new ProposalInbox(
    store,
    path.join(
      runtimeRoot(),
      'proposals',
      createHash('sha256')
        .update(process.platform === 'win32' ? root.toLowerCase() : root)
        .digest('hex'),
    ),
  );
  const clients = new Set<ServerResponse>();
  const activityClients = new Set<ServerResponse>();
  const liveDrawingClients = new Set<ServerResponse>();
  const drawing = new LiveDrawingSession(randomUUID);
  let drawingCommit: TransactionRequest | undefined;
  const shareDrawing = () => {
    const message = `event: drawing\ndata: ${JSON.stringify(drawing.read())}\n\n`;
    for (const client of liveDrawingClients) client.write(message);
  };
  const unsubscribeActivity = activity.subscribe((event) => {
    const data = `event: activity\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of activityClients) {
      if (client.writableLength > 512 * 1024) client.destroy();
      else client.write(data);
    }
  });
  const unsubscribeProposals = proposals.subscribe(() => {
    const message = `event: proposals\ndata: ${JSON.stringify({ epoch: initial.epoch })}\n\n`;
    for (const client of clients) client.write(message);
  });
  const exports = new ExportManager(root, authority);
  const assetPreviews = new AssetPreviewManager(root);
  const selections = new SelectionLeases();
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  const refreshPaths = new Set<string>();
  let closed = false;
  const commit = async (request: TransactionRequest, previewHash?: string) => {
    try {
      return await store.commit(request, previewHash);
    } catch (error) {
      const code = (error as { code?: string }).code ?? 'SAVE_ERROR';
      void activity
        .failure((request ?? {}) as unknown as Record<string, unknown>, code)
        .catch((issue: unknown) => {
          server.config.logger.error(`Huandeng activity: ${String(issue)}`);
        });
      throw error;
    }
  };

  const unsubscribe = store.subscribe((event) => {
    void activity.document(event)?.catch((error: unknown) => {
      server.config.logger.error(`Huandeng activity: ${String(error)}`);
    });
    recordCheckpoint(root, store.getCheckpointSnapshot(event), event);
    const data = `id: ${event.epoch}:${event.sequence}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const client of clients) client.write(data);
  });
  const heartbeat = setInterval(() => {
    for (const client of clients) client.write(': heartbeat\n\n');
    for (const client of activityClients) client.write(': heartbeat\n\n');
    shareDrawing();
  }, 20000);
  heartbeat.unref();
  try {
    server.watcher.add(root);
  } catch (error) {
    unsubscribe();
    unsubscribeActivity();
    clearInterval(heartbeat);
    await activity.close();
    await store.close();
    throw error;
  }
  const watch = (_event: string, file: string) => {
    const rel = path.relative(root, file);
    if (
      rel.startsWith('..') ||
      path.isAbsolute(rel) ||
      rel.startsWith(`Exports${path.sep}`) ||
      /^\..+\.huandeng-[0-9a-f-]+\.tmp$/i.test(path.basename(file))
    )
      return;
    refreshPaths.add(file);
    if (refreshPaths.size > 1024) {
      refreshPaths.clear();
      refreshPaths.add(root);
    }
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      const paths = [...refreshPaths];
      refreshPaths.clear();
      if (!closed)
        void store.refreshWatchedPaths(paths).catch((error: unknown) => {
          server.config.logger.error(`Huandeng refresh: ${String(error)}`);
        });
    }, 180);
  };
  server.watcher.on('all', watch);

  const addressUrl = () => {
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Server is not listening.');
    return `http://127.0.0.1:${address.port}`;
  };
  let publishingSession: Promise<string> | undefined;
  const publishSession = async () => {
    const url = addressUrl();
    // Preserve the established writer path for older local clients. Readers have their own leases.
    const file = discoveryPath(canonicalEntry, initial.writable ? undefined : url);
    await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const record: SessionDiscovery = {
      entry: canonicalEntry,
      url,
      pid: process.pid,
      epoch: initial.epoch,
      protocol: 2,
      capabilities,
      agentToken: authority.agentToken,
      launcherToken: authority.launcherToken,
    };
    const temporary = `${file}.${initial.epoch}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify(record), { mode: 0o600, flag: 'wx' });
      await fs.rename(temporary, file);
    } finally {
      await fs.rm(temporary, { force: true }).catch(() => {});
    }
    return file;
  };
  server.httpServer?.once('listening', () => {
    publishingSession = publishSession();
    void publishingSession.catch((error: unknown) => {
      server.config.logger.error(`Huandeng session discovery: ${String(error)}`);
    });
  });
  const privateProfile = await readCompanionDesktopProfile(
    server.desktopCompanionAssets ? process.env.HUANDENG_COMPANION_PRIVATE_PROFILE : undefined,
    root,
  );
  const privateConfigured = privateProfile.state;
  let companionMode: 'local' | 'private' = 'local';
  let companion: Awaited<ReturnType<typeof startCompanion>> | undefined;
  let startingCompanion: Promise<Awaited<ReturnType<typeof startCompanion>>> | undefined;
  const companionStatus = () =>
    companion
      ? {
          running: true,
          mode: companionMode,
          privateConfigured,
          origin: companion.origin,
          pageId: companion.scope.pageId,
          pageLabel:
            store.getSnapshot().pages.find((p) => p.pageId === companion?.scope.pageId)
              ?.shortCode ?? undefined,
          paired: companion.activeCount(),
        }
      : { running: false, paired: 0, privateConfigured };
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      closed = true;
      editorControl.close();
      if (refreshTimer) clearTimeout(refreshTimer);
      clearInterval(heartbeat);
      server.watcher.off('all', watch);
      unsubscribe();
      unsubscribeActivity();
      unsubscribeProposals();
      for (const client of clients) client.end();
      for (const client of activityClients) client.end();
      for (const client of liveDrawingClients) client.end();
      await startingCompanion?.catch(() => undefined);
      await companion?.stop();
      await exports.dispose();
      await assetPreviews.dispose();
      await activity.close();
      await (async () => {
        const file = await publishingSession;
        if (!file) return;
        const record: SessionDiscovery = JSON.parse(await fs.readFile(file, 'utf8'));
        if (record.epoch === initial.epoch) await fs.rm(file);
      })().catch(() => {});
      await store.close();
    })());
  shutdowns.set(server.middlewares, close);
  server.httpServer?.once('close', () => {
    void close();
  });

  server.middlewares.use(async (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('content-security-policy', "frame-ancestors 'none'");
    if (!url.pathname.startsWith('/__pptd/')) return next();
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('cross-origin-resource-policy', 'same-origin');
    res.setHeader(
      'content-security-policy',
      "sandbox; default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    );
    try {
      const host = new URL(`http://${req.headers.host}`);
      const remote = req.socket.remoteAddress ?? '';
      if (
        !['127.0.0.1', 'localhost', '[::1]'].includes(host.hostname) ||
        !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote)
      ) {
        return json(res, 403, { code: 'LOCAL_ONLY', message: 'Use a loopback Huandeng session.' });
      }
      if (req.headers.origin && req.headers.origin !== host.origin) {
        return json(res, 403, {
          code: 'ORIGIN_MISMATCH',
          message: 'Cross-origin access is denied.',
        });
      }
      const method = req.method ?? 'GET';
      const route = url.pathname.slice('/__pptd'.length);
      if (method === 'GET' && route === '/health')
        return json(res, 200, { ready: true, desktopProtocol: 2, capabilities });
      if (method === 'POST' && route === '/close-guard') {
        if (!authority.isLauncher(req.headers['x-huandeng-launcher']))
          return json(res, 403, { code: 'LAUNCHER_REQUIRED', message: 'Desktop close only.' });
        const body = (await readBody(req, 4096)) as { action?: unknown; leaseId?: unknown };
        if (
          !body ||
          typeof body.leaseId !== 'string' ||
          !/^[a-f0-9-]{36}$/.test(body.leaseId) ||
          (body.action !== 'acquire' && body.action !== 'release')
        )
          throw new PptdError('INVALID_REQUEST', 'Invalid close attempt.');
        if (body.action === 'release') {
          drawing.resumeClose(body.leaseId);
          return json(res, 200, { epoch: initial.epoch, released: true });
        }
        const result = await drawing.prepareClose(body.leaseId);
        return json(res, 200, { epoch: initial.epoch, ...result });
      }
      if (method === 'POST' && (route === '/auth/ui' || route === '/auth/launch')) {
        if (!authority.isLauncher(req.headers['x-huandeng-launcher']))
          return json(res, 403, {
            code: 'LAUNCHER_REQUIRED',
            message: 'Open the Project from HUANDENG.',
          });
        return json(
          res,
          200,
          route === '/auth/ui' ? authority.createUiCapability() : authority.createLaunchTicket(),
        );
      }
      if (method === 'POST' && route === '/auth/exchange') {
        const body = (await readBody(req, 4096)) as { ticket?: unknown };
        const capability = authority.exchangeLaunch(body?.ticket);
        return capability
          ? json(res, 200, capability)
          : json(res, 403, {
              code: 'LAUNCH_EXPIRED',
              message: 'Open the Project from HUANDENG again.',
            });
      }
      const capability = authority.authenticate(req.headers['x-huandeng-token']);
      const resource = authority.authorizeResource(route, url.searchParams, method);
      if (
        (!capability && !resource) ||
        (capability && !authority.permits(capability, route, method))
      ) {
        return json(res, 403, {
          code: 'SESSION_TOKEN_REQUIRED',
          message: 'Open this Project from HUANDENG or reconnect the local client.',
        });
      }
      if (method !== 'GET' && method !== 'POST')
        return json(res, 405, { code: 'METHOD_NOT_ALLOWED', message: 'Use GET or POST.' });
      if (route === '/capabilities' && method === 'GET')
        return json(
          res,
          200,
          functionalCapabilities(url.searchParams.get('domain') ?? 'summary', editorControl.list()),
        );
      if (route.startsWith('/editor/')) {
        if (capability?.role !== 'agent' && capability?.role !== 'ui')
          return json(res, 403, {
            code: 'EDITOR_CONTROL_FORBIDDEN',
            message: 'Live control requires a local Agent or Editor session.',
          });
        if (route === '/editor/clients' && method === 'GET')
          return json(res, 200, {
            deckId: initial.deckId,
            epoch: initial.epoch,
            clients: editorControl.list(),
          });
        const receipt = /^\/editor\/receipts\/([^/]+)$/.exec(route);
        if (receipt && method === 'GET')
          return json(
            res,
            200,
            editorControl.read(capability.token, decodeURIComponent(receipt[1])),
          );
        if (route === '/editor/execute' && method === 'POST') {
          const request = await readBody(req, 40 * 1024 * 1024);
          const submitted = editorControl.submit(capability.token, request);
          return json(res, 200, await editorControl.wait(capability.token, submitted.requestId));
        }
        if (capability.role !== 'ui')
          return json(res, 403, {
            code: 'UI_SESSION_REQUIRED',
            message: 'Only the owning Editor may receive and acknowledge its commands.',
          });
        if (route === '/editor/commands' && method === 'GET') {
          const abort = new AbortController();
          res.once('close', () => abort.abort());
          const command = await editorControl.next(
            capability.token,
            url.searchParams.get('clientId'),
            url.searchParams.get('leaseId'),
            abort.signal,
          );
          if (!res.destroyed) return json(res, 200, command);
          return;
        }
        if (method !== 'POST') return json(res, 405, { code: 'METHOD_NOT_ALLOWED' });
        const body = await readBody(
          req,
          route === '/editor/results' ? 40 * 1024 * 1024 : 512 * 1024,
        );
        if (route === '/editor/register')
          return json(res, 200, editorControl.register(capability.token, body));
        if (route === '/editor/heartbeat')
          return json(res, 200, editorControl.heartbeat(capability.token, body));
        if (route === '/editor/unregister')
          return json(res, 200, editorControl.unregister(capability.token, body));
        if (route === '/editor/results')
          return json(res, 200, editorControl.complete(capability.token, body));
        return json(res, 404, {
          code: 'TARGET_NOT_FOUND',
          message: 'Unknown editor control endpoint.',
        });
      }
      if (route.startsWith('/companion/')) {
        if (capability?.role !== 'ui' || !server.desktopCompanionAssets)
          return json(res, 403, {
            code: 'UI_APPROVAL_REQUIRED',
            message: 'Manage tablet pairing from HUANDENG Editor on Windows.',
          });
        if (method === 'GET' && route === '/companion/status')
          return json(res, 200, companionStatus());
        if (method !== 'POST') return json(res, 405, { code: 'METHOD_NOT_ALLOWED' });
        if (route === '/companion/stop') {
          if (startingCompanion)
            throw new PptdError('INVALID_REQUEST', 'Pairing is still starting.');
          await companion?.stop();
          companion = undefined;
          return json(res, 200, companionStatus());
        }
        if (route !== '/companion/start' && route !== '/companion/invite')
          return json(res, 404, { code: 'TARGET_NOT_FOUND' });
        const request = (await readBody(req, 4096)) as Record<string, unknown> | null;
        const scope = parseRenderScope(request);
        if (
          Object.keys(request ?? {}).some(
            (key) => !['deckId', 'pageId', 'pageRevision', 'renderRevision', 'mode'].includes(key),
          )
        )
          throw new PptdError(
            'INVALID_REQUEST',
            'Only a saved slide and a pairing mode may be selected.',
          );
        const mode = request?.mode ?? 'local';
        if (mode !== 'local' && mode !== 'private')
          throw new PptdError('INVALID_REQUEST', 'Invalid tablet pairing mode.');
        if (route === '/companion/start' && mode === 'private' && privateProfile.state !== 'ready')
          throw new PptdError('INVALID_REQUEST', 'Private tablet connection is not configured.');
        if (closed || startingCompanion)
          throw new PptdError('INVALID_REQUEST', 'Pairing is busy. Try again.');
        if (route === '/companion/start') {
          if (companion)
            throw new PptdError('INVALID_REQUEST', 'Stop the current tablet session first.');
          const writer = new HuandengClient(addressUrl(), authority.agentToken, initial.epoch);
          const start = startCompanion(writer, scope.pageId, {
            assets: server.desktopCompanionAssets,

            paint: {
              editorRoot: path.dirname(server.desktopCompanionAssets),
              read: (approved) => readRasterArt(root, store, approved.pageId, undefined),
              save: (approved, payload, stillPaired) =>
                saveRasterArt(
                  root,
                  store,
                  {
                    pageId: approved.pageId,
                    pageRevision: approved.pageRevision,
                    requestId: payload.requestId,
                    elementId: payload.elementId,
                    png: payload.png,
                    psd: payload.psd,
                  },
                  { renderRevision: approved.renderRevision, stillPaired },
                ),
              reference: async (approved) => {
                const job = await exports.create(store.getSnapshot(), {
                  format: 'png',
                  previewScope: approved,
                  companionNativeReference: true,
                  serverUrl: addressUrl(),
                });
                return readSlidePreviewReceipt(writer, approved, job, 'native-only');
              },
            },

            initialScope: scope,
            ...(mode === 'private' && privateProfile.state === 'ready'
              ? privateProfile.profile
              : {}),
          });
          startingCompanion = start;
          try {
            const next = await start;
            if (closed) {
              await next.stop();
              throw new PptdError('INVALID_REQUEST', 'The Project is closing.');
            }
            companion = next;
            companionMode = mode;
            void next.closed.then(() => {
              if (companion === next) companion = undefined;
            });
            try {
              const invitation = await next.issue(scope);
              return json(res, 200, { ...companionStatus(), ...invitation });
            } catch (error) {
              await next.stop();
              throw error;
            }
          } finally {
            startingCompanion = undefined;
          }
        }
        if (
          !companion ||
          companion.scope.pageId !== scope.pageId ||
          companion.scope.deckId !== scope.deckId
        )
          throw new PptdError('TARGET_NOT_FOUND', 'The tablet session belongs to another slide.');
        return json(res, 200, { ...companionStatus(), ...(await companion.issue(scope)) });
      }
      if (route === '/raster-art') {
        if (capability?.role !== 'ui')
          return json(res, 403, {
            code: 'UI_APPROVAL_REQUIRED',
            message: 'Open artwork through the Editor.',
          });
        if (method === 'GET')
          return json(
            res,
            200,
            await readRasterArt(
              root,
              store,
              url.searchParams.get('pageId'),
              url.searchParams.get('elementId'),
            ),
          );
        const body = await readBody(req, 33 * 1024 * 1024);
        if (!body || typeof body !== 'object' || Array.isArray(body))
          throw new PptdError('INVALID_REQUEST', 'A JSON object is required.');
        return json(res, 200, await saveRasterArt(root, store, body as Record<string, unknown>));
      }
      const token = capability?.token ?? '';
      if (method === 'POST' && route === '/auth/capture' && capability)
        return json(res, 200, authority.createCaptureCapability());
      if (method === 'POST' && route === '/auth/capture/revoke' && capability?.role === 'capture') {
        authority.revoke(capability.token);
        return json(res, 200, { revoked: true });
      }
      if (method === 'POST' && route === '/auth/resources' && capability) {
        const body = (await readBody(req, 8 * 1024 * 1024)) as { resources?: ResourceRequest[] };
        if (!Array.isArray(body?.resources) || body.resources.length > 1000)
          throw new PptdError('INVALID_REQUEST', 'Request at most 1000 resource tickets.');
        const revisions = new Map<string, string>();
        const tickets = [];
        for (const item of body.resources) {
          if (!item || typeof item.route !== 'string')
            throw new PptdError('INVALID_REQUEST', 'Invalid resource request.');
          const request: ResourceRequest = {
            route: item.route,
            ...(typeof item.path === 'string' ? { path: item.path } : {}),
            ...(typeof item.revision === 'string' ? { revision: item.revision } : {}),
            ...(typeof item.size === 'string' ? { size: item.size } : {}),
          };
          if (
            (request.route === '/asset' || request.route === '/asset-preview') &&
            !/^sha256:[a-f\d]{64}$/.test(request.revision ?? '')
          ) {
            const source = request.path ?? '';
            let revision = revisions.get(source);
            if (!revision) {
              try {
                revision =
                  'sha256:' +
                  createHash('sha256')
                    .update(await readProjectAsset(root, source))
                    .digest('hex');
              } catch (error) {
                if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? ''))
                  continue;
                throw error;
              }
              revisions.set(source, revision);
            }
            request.revision = revision;
          }
          try {
            tickets.push(authority.issueResource(request, capability));
          } catch (error) {
            throw new PptdError(
              'INVALID_REQUEST',
              error instanceof Error ? error.message : 'Invalid resource.',
            );
          }
        }
        return json(res, 200, tickets);
      }
      if (method === 'GET' && (route === '/session' || route === '/current')) {
        const snapshot =
          route === '/current' ? await store.getCurrentSnapshot() : await store.refreshExternal();
        return json(res, 200, {
          ...snapshot,
          entry: path.join(root, snapshot.entry),
          sessionToken: token,
          desktopProtocol: 2,
          capabilities,
        });
      }
      if (method === 'GET' && route === '/changes') {
        const update = await store.getSnapshotUpdate({
          epoch: url.searchParams.get('epoch') ?? '',
          sequence: Number(url.searchParams.get('sequence')),
          manifestRevision: url.searchParams.get('manifestRevision') ?? '',
          metadataRevision:
            url.searchParams.get('metadataRevision') === 'null'
              ? null
              : (url.searchParams.get('metadataRevision') ?? null),
        } as SnapshotCursor);
        return json(res, 200, {
          ...update,
          snapshot: {
            ...update.snapshot,
            capabilities,
            entry: path.join(root, update.snapshot.entry),
          },
          sessionToken: token,
          desktopProtocol: 2,
          capabilities,
        });
      }
      if (method === 'GET' && route === '/proposals') return json(res, 200, await proposals.list());
      const proposalDetail = /^\/proposals\/([^/]+)$/.exec(route);
      if (method === 'GET' && proposalDetail)
        return json(
          res,
          200,
          await proposals.detail(decodeURIComponent(proposalDetail[1]), capability?.role === 'ui'),
        );
      if (method === 'GET' && route === '/project') {
        return json(res, 200, await readProjectTree(root, store.getSnapshot()));
      }
      if (method === 'GET' && route === '/project-file-preview') {
        return json(
          res,
          200,
          await readProjectFilePreview(root, url.searchParams.get('path') ?? ''),
        );
      }
      if (method === 'GET' && route === '/project-file-preview/image') {
        const image = await readProjectFileImage(
          root,
          url.searchParams.get('path') ?? '',
          url.searchParams.get('revision'),
        );
        res.writeHead(200, {
          'content-type': image.contentType,
          'content-length': image.data.length,
          etag: `"${image.revision}"`,
        });
        return res.end(image.data);
      }
      if (method === 'GET' && route === '/cut') {
        const snapshot = await store.refreshExternal();
        const presentationId = url.searchParams.get('presentationId');
        if (presentationId) resolvePresentation(snapshot, presentationId);
        return json(res, 200, {
          deckId: snapshot.deckId,
          metadataRevision: snapshot.metadataRevision,
          cutSheets: (snapshot.metadata.cutSheets ?? []).filter(
            (sheet) => !presentationId || sheet.sequenceId === presentationId,
          ),
        });
      }
      if (method === 'GET' && route === '/project-model') {
        await store.refreshExternal();
        return json(res, 200, readProjectModel(store.getSnapshot().metadata));
      }
      if (method === 'GET' && route === '/design-audit') {
        let snapshot = await store.refreshExternal();
        if (url.searchParams.has('presentationId')) {
          snapshot = await presentationSnapshot(
            snapshot,
            url.searchParams.get('presentationId'),
            (pageId, versionId) => store.readPageVersion(pageId, versionId),
          );
        }
        const options: DesignAuditOptions = {};
        if (url.searchParams.has('language'))
          options.language = url.searchParams.get('language') as DesignAuditOptions['language'];
        if (url.searchParams.has('expectedBackground'))
          options.expectedBackground = url.searchParams.get('expectedBackground') ?? '';
        for (const key of ['maxTitleSize', 'maxBodySize'] as const)
          if (url.searchParams.has(key)) options[key] = Number(url.searchParams.get(key));
        if (url.searchParams.has('requireSectionDividers')) {
          const value = url.searchParams.get('requireSectionDividers');
          if (value !== 'true' && value !== 'false')
            throw new PptdError('INVALID_REQUEST', 'requireSectionDividers must be true or false.');
          options.requireSectionDividers = value === 'true';
        }
        return json(res, 200, await readSlideDesignAudit(root, snapshot, options));
      }
      if (method === 'GET' && route === '/assets') {
        const snapshot = await store.refreshExternal();
        const options: AssetLibraryOptions = {};
        for (const key of ['query', 'pageId'] as const)
          if (url.searchParams.has(key)) options[key] = url.searchParams.get(key) ?? '';
        if (url.searchParams.has('kind'))
          options.kind = url.searchParams.get('kind') as AssetLibraryOptions['kind'];
        if (url.searchParams.has('filter'))
          options.filter = url.searchParams.get('filter') as AssetLibraryOptions['filter'];
        for (const key of ['offset', 'limit'] as const)
          if (url.searchParams.has(key)) options[key] = Number(url.searchParams.get(key));
        return json(res, 200, await readAssetLibrary(root, snapshot, options));
      }
      if (method === 'GET' && route === '/story-briefing') {
        const snapshot = await store.refreshExternal();
        const options = {
          ...(url.searchParams.has('pageId')
            ? { pageId: url.searchParams.get('pageId') ?? '' }
            : {}),
          ...(url.searchParams.has('presentationId')
            ? { presentationId: url.searchParams.get('presentationId') ?? '' }
            : {}),
          ...(url.searchParams.has('occurrenceId')
            ? { occurrenceId: url.searchParams.get('occurrenceId') ?? '' }
            : {}),
        };
        return json(
          res,
          200,
          await readStoryBriefing(snapshot, options, (pageId, versionId) =>
            store.readPageVersion(pageId, versionId),
          ),
        );
      }
      if (method === 'GET' && /^\/presentations\/[^/]+$/.test(route)) {
        await store.refreshExternal();
        return json(
          res,
          200,
          await presentationSnapshot(
            store.getSnapshot(),
            decodeURIComponent(route.slice('/presentations/'.length)),
            (pageId, versionId) => store.readPageVersion(pageId, versionId),
          ),
        );
      }
      const versionRoute = /^\/pages\/([^/]+)\/versions(?:\/([^/]+))?$/.exec(route);
      if (method === 'GET' && versionRoute) {
        await store.refreshExternal();
        const pageId = decodeURIComponent(versionRoute[1]);
        return json(
          res,
          200,
          versionRoute[2]
            ? await store.readPageVersion(pageId, decodeURIComponent(versionRoute[2]))
            : url.searchParams.get('view') === 'operations'
              ? await store.pageHistory(pageId)
              : url.searchParams.get('view') === 'diagnostics'
                ? await store.pageCheckpointListing(pageId)
                : await store.pageCheckpoints(pageId),
        );
      }
      if (method === 'GET' && /^\/pages\/[^/]+$/.test(route)) {
        return json(
          res,
          200,
          await store.readPage(decodeURIComponent(route.slice('/pages/'.length))),
        );
      }
      if (method === 'GET' && /^\/reviews\/[^/]+$/.test(route)) {
        return json(
          res,
          200,
          await store.operationReview(
            decodeURIComponent(route.slice('/reviews/'.length)),
            url.searchParams.get('pageId') ?? undefined,
          ),
        );
      }
      if (method === 'GET' && route === '/history')
        return json(
          res,
          200,
          await store.history({
            ...(url.searchParams.has('offset')
              ? { offset: Number(url.searchParams.get('offset')) }
              : {}),
            ...(url.searchParams.has('limit')
              ? { limit: Number(url.searchParams.get('limit')) }
              : {}),
          }),
        );
      if (route === '/live-drawing' && method === 'GET') return json(res, 200, drawing.read());
      if (route === '/live-drawing/events' && method === 'GET') {
        if (capability?.role !== 'ui') return json(res, 403, { message: 'Editor only.' });
        res.writeHead(200, { 'content-type': 'text/event-stream', connection: 'keep-alive' });
        res.write(`event: drawing\ndata: ${JSON.stringify(drawing.read())}\n\n`);
        liveDrawingClients.add(res);
        req.on('close', () => liveDrawingClients.delete(res));
        return;
      }
      if (route === '/live-drawing/stop' && method === 'POST') {
        if (capability?.role !== 'ui') return json(res, 403, { message: 'Editor only.' });
        const input = readLiveDrawingWrite(await readBody(req, 1024));
        if (input.action !== 'cancel' || !drawing.stop(input.sessionId))
          throw new PptdError('INVALID_REQUEST', 'This drawing has already ended.');
        drawingCommit = undefined;
        shareDrawing();
        return json(res, 200, { cancelled: true });
      }
      if ((route === '/live-drawing' || route === '/live-drawing/retry') && method === 'POST') {
        const editorRetry = route === '/live-drawing/retry';
        if (capability?.role !== (editorRetry ? 'ui' : 'agent'))
          return json(res, 403, { message: editorRetry ? 'Editor only.' : 'Agent only.' });
        const input = readLiveDrawingWrite(await readBody(req, 16 * 1024));
        if (editorRetry && input.action !== 'finish')
          throw new PptdError('INVALID_REQUEST', 'Only a failed drawing save can be retried here.');
        if (input.action === 'finish') {
          const receipt = editorRetry
            ? drawing.receiptForEditor(input.sessionId)
            : drawing.receipt(capability.token, input.sessionId);
          if (receipt) return json(res, 200, receipt);
        }
        const snap = store.getSnapshot();
        if (!snap.writable) throw new PptdError('READ_ONLY', 'This project is read-only.');
        const current = drawing.read();
        const pageId = input.action === 'start' ? input.scope.pageId : current?.pageId;
        const page = snap.pages.find((item) => item.pageId === pageId && item.state === 'active');
        try {
          if (input.action === 'finish') {
            let committedHere = false;
            const finishDrawing = editorRetry
              ? drawing.finishForEditor.bind(drawing)
              : drawing.finish.bind(drawing, capability.token);
            const receipt = await finishDrawing(input.sessionId, page ?? null, async (draft) => {
              if (!drawingCommit) {
                const elements = liveDrawingElements(draft, snap.size);
                drawingCommit = {
                  requestId: draft.sessionId,
                  deckId: snap.deckId,
                  actor: 'canvas-agent',
                  expected: { pages: { [draft.pageId]: draft.pageRevision } },
                  operations: elements.map((element) => ({
                    op: 'element.add' as const,
                    pageId: draft.pageId,
                    element,
                  })),
                };
              }
              if (drawingCommit.requestId !== draft.sessionId)
                throw new PptdError(
                  'INVALID_REQUEST',
                  'The pending drawing commit belongs to another session.',
                );
              const transaction = await commit(drawingCommit);
              committedHere = true;
              return transaction;
            });
            drawingCommit = undefined;
            if (committedHere) {
              const message = `event: drawing-complete\ndata: ${JSON.stringify({ pageId, operationId: receipt.operationId, transaction: receipt })}\n\n`;
              for (const client of liveDrawingClients) client.write(message);
            }
            return json(res, 200, receipt);
          }
          const draft = drawing.write(capability.token, input, page ?? null);
          if (input.action === 'start' || input.action === 'cancel') drawingCommit = undefined;
          return json(
            res,
            200,
            draft
              ? { sessionId: draft.sessionId, strokeCount: draft.strokes.length }
              : { cancelled: true },
          );
        } finally {
          shareDrawing();
        }
      }
      if (method === 'GET' && route === '/activity') return json(res, 200, activity.snapshot());
      if (method === 'GET' && route === '/activity/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', connection: 'keep-alive' });
        res.write(
          `event: connected\ndata: ${JSON.stringify({ deckId: initial.deckId, epoch: initial.epoch })}\n\n`,
        );
        activityClients.add(res);
        req.on('close', () => activityClients.delete(res));
        return;
      }
      if (method === 'GET' && route === '/selection') return json(res, 200, selections.read());
      if (method === 'GET' && route === '/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', connection: 'keep-alive' });
        const snapshot = await store.getSnapshot();
        res.write(
          'event: connected\ndata: ' +
            JSON.stringify({ epoch: snapshot.epoch, sequence: snapshot.sequence }) +
            '\n\n',
        );
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (method === 'GET' && (route === '/asset' || route === '/asset-preview'))
        return await assetPreviews.respond(url.searchParams, route === '/asset-preview', req, res);
      if (method === 'GET' && route.startsWith('/exports/')) {
        const [, , id, kind] = route.split('/');
        return exports.respond(id, kind, url.searchParams, res);
      }
      if (method === 'GET' && route === '/video/capabilities')
        return json(res, 200, await exports.videoCapabilities());
      if (method !== 'POST') return json(res, 404, { message: 'Unknown Huandeng endpoint.' });
      const body = (await readBody(
        req,
        route === '/assets/import-video'
          ? 104 * 1024 * 1024
          : route === '/assets/convert-gif'
            ? 45 * 1024 * 1024
            : route === '/assets/recognize-local-figure'
              ? 13 * 1024 * 1024
              : route === '/assets/import'
                ? 48 * 1024 * 1024
                : 8 * 1024 * 1024,
      )) as Record<string, unknown>;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new PptdError('INVALID_REQUEST', 'A JSON object is required.');
      }
      const proposalAction = /^\/proposals\/([^/]+)\/(decision|subset)$/.exec(route);
      if ((route === '/proposals' || proposalAction) && !initial.writable)
        throw new PptdError('READ_ONLY', 'This project is read-only.');
      if (route === '/proposals')
        return json(
          res,
          201,
          await proposals.submit(body as Parameters<ProposalInbox['submit']>[0]),
        );
      if (proposalAction) {
        if (capability?.role !== 'ui')
          return json(res, 403, {
            code: 'UI_APPROVAL_REQUIRED',
            message: 'Review this proposal in the Editor.',
          });
        const id = decodeURIComponent(proposalAction[1]);
        return json(
          res,
          200,
          proposalAction[2] === 'decision'
            ? await proposals.decide(
                id,
                body as unknown as Parameters<ProposalInbox['decide']>[1],
                true,
              )
            : await proposals.subset(id, body as Parameters<ProposalInbox['subset']>[1], true),
        );
      }
      if (route === '/activity') {
        if (!initial.writable) throw new PptdError('READ_ONLY', 'This project is read-only.');
        return json(res, 200, await activity.report(body));
      }
      if (route === '/video/cancel' || route === '/exports/cancel') {
        if (typeof body.jobId !== 'string')
          throw new PptdError('INVALID_REQUEST', 'jobId is required.');
        return json(res, 200, exports.cancel(body.jobId));
      }
      if (route === '/export' && body.format === 'zip') {
        const forbidden = [
          'presentationId',
          'pageId',
          'occurrenceId',
          'includeHidden',
          'includeCut',
          'expectedVersionId',
          'resolution',
          'fps',
          'staticDurationMs',
          'endHoldMs',
          'cueHoldMs',
        ];
        if (forbidden.some((key) => Object.hasOwn(body, key)))
          throw new PptdError(
            'INVALID_REQUEST',
            'Project ZIP includes the entire Project, including its Cut Desk work. Omit scope and video options.',
          );
        await store.refreshExternal();
        return json(
          res,
          202,
          await exports.startProjectArchive(
            store.getSnapshot(),
            (directory, signal, progress, excludeRoots) =>
              store.captureProjectArchive(directory, signal, progress, excludeRoots),
          ),
        );
      }
      if (route === '/video') {
        if (body.includeHidden !== undefined && typeof body.includeHidden !== 'boolean')
          throw new PptdError('INVALID_REQUEST', 'includeHidden must be a boolean.');
        if (body.includeCut !== undefined && typeof body.includeCut !== 'boolean')
          throw new PptdError('INVALID_REQUEST', 'includeCut must be a boolean.');
        if (
          body.presentationId !== undefined &&
          body.presentationId !== null &&
          typeof body.presentationId !== 'string'
        )
          throw new PptdError('INVALID_REQUEST', 'presentationId must be a string or null.');
        for (const key of ['pageId', 'occurrenceId'])
          if (body[key] !== undefined && typeof body[key] !== 'string')
            throw new PptdError('INVALID_REQUEST', `${key} must be a string.`);
        await store.refreshExternal();
        const source = store.getSnapshot();
        const snapshot = await presentationSnapshot(
          source,
          typeof body.presentationId === 'string' ? body.presentationId : null,
          (pageId, versionId) => store.readPageVersion(pageId, versionId),
        );
        return json(
          res,
          202,
          await exports.startVideo(snapshot, {
            ...(Object.fromEntries(
              [
                'pageId',
                'occurrenceId',
                'includeHidden',
                'resolution',
                'fps',
                'staticDurationMs',
                'endHoldMs',
                'cueHoldMs',
              ]
                .filter((key) => body[key] !== undefined)
                .map((key) => [key, body[key]]),
            ) as VideoExportOptions),
            serverUrl: addressUrl(),
            includeCut: body.includeCut === true,
            expectedVersionId: expectedExportVersion(body.expectedVersionId),
            writeToProject: source.writable,
          }),
        );
      }
      if (route === '/authoring/plan') {
        const snapshot = await store.refreshExternal();
        const plan = planAuthoringAction(snapshot, body);
        return json(res, 200, { ...plan, preview: await store.preview(plan.transaction) });
      }
      if (route === '/transactions')
        return json(res, 200, await commit(body as unknown as TransactionRequest));
      if (route === '/proposals/preview')
        return json(res, 200, await store.preview(body.transaction as TransactionRequest));
      if (route === '/proposals/apply') {
        if (typeof body.previewHash !== 'string')
          throw new PptdError(
            'INVALID_REQUEST',
            'previewHash is required for a proposal application.',
          );
        return json(
          res,
          200,
          await commit(body.transaction as TransactionRequest, body.previewHash),
        );
      }
      if (route === '/recover') {
        const snapshot = await store.recoverPending();
        return json(res, 200, {
          ...snapshot,
          entry: path.join(root, snapshot.entry),
          sessionToken: token,
          desktopProtocol: 2,
          capabilities,
        });
      }
      if (route === '/assets/convert-gif') {
        if (!store.getSnapshot().writable)
          throw new PptdError('READ_ONLY', 'This project is read-only.');
        return json(
          res,
          200,
          await convertMp4ToGif(root, { name: body.name, base64: body.base64 }),
        );
      }
      if (route === '/assets/import-video') {
        if (!store.getSnapshot().writable)
          throw new PptdError('READ_ONLY', 'This project is read-only.');
        return json(res, 200, await importVideo(root, body));
      }
      if (route === '/assets/recognize-local-figure') {
        if (!store.getSnapshot().writable)
          throw new PptdError('READ_ONLY', 'This project is read-only.');
        return json(res, 200, await recognizeLocalFigure(body.name, body.base64));
      }
      if (route === '/assets/import') {
        if (!store.getSnapshot().writable)
          throw new PptdError('READ_ONLY', 'This project is read-only.');
        return json(res, 200, await importImage(root, { name: body.name, base64: body.base64 }));
      }
      if (route === '/story' || route === '/frame')
        return json(res, 200, await recordStory(store, body as unknown as StoryRecordRequest));
      if (route === '/checkpoints')
        return json(
          res,
          200,
          await store.createProjectCheckpoints(body as unknown as CreateProjectCheckpointsRequest),
        );
      const checkpointRoute = /^\/pages\/([^/]+)\/checkpoints$/.exec(route);
      if (checkpointRoute)
        return json(
          res,
          200,
          await store.createPageCheckpoint({
            ...body,
            pageId: decodeURIComponent(checkpointRoute[1]),
          } as unknown as CreatePageCheckpointRequest),
        );
      const restoreRoute = /^\/pages\/([^/]+)\/restore$/.exec(route);
      if (restoreRoute) {
        if (
          typeof body.versionId !== 'string' ||
          typeof body.requestId !== 'string' ||
          typeof body.expectedPageRevision !== 'string'
        )
          throw new PptdError(
            'INVALID_REQUEST',
            'versionId, requestId and expectedPageRevision are required.',
          );
        return json(
          res,
          200,
          await store.restorePageVersion({
            pageId: decodeURIComponent(restoreRoute[1]),
            versionId: body.versionId,
            requestId: body.requestId,
            expectedPageRevision: body.expectedPageRevision,
            ...(Object.hasOwn(body, 'expectedMetadataRevision')
              ? { expectedMetadataRevision: body.expectedMetadataRevision as string | null }
              : {}),
            actor: typeof body.actor === 'string' ? body.actor : 'agent',
          }),
        );
      }
      if (route === '/undo' || route === '/redo') {
        if (typeof body.operationId !== 'string')
          throw new PptdError('INVALID_REQUEST', 'operationId is required.');
        const method = route === '/undo' ? store.undo.bind(store) : store.redo.bind(store);
        return json(
          res,
          200,
          await method(
            body.operationId,
            typeof body.requestId === 'string' ? body.requestId : randomUUID(),
            typeof body.actor === 'string' ? body.actor : 'human',
          ),
        );
      }
      if (route === '/selection') {
        if (capability?.role !== 'ui') return json(res, 403, { message: 'Editor selection only.' });
        const reservation = selections.reserve(capability.token, body);
        if (!reservation) return json(res, 200, selections.read());
        if (body.pageId !== null && typeof body.pageId !== 'string')
          throw new PptdError('INVALID_REQUEST', 'Invalid pageId.');
        const ids = body.elementIds;
        if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string'))
          throw new PptdError('INVALID_REQUEST', 'Invalid elementIds.');
        if (typeof body.pageId === 'string') {
          if (typeof body.presentationId === 'string') {
            const reference = resolvePresentation(
              store.getSnapshot(),
              body.presentationId,
            ).pages.find((item) => item.occurrenceId === body.occurrenceId);
            if (
              !reference ||
              reference.pageId !== body.pageId ||
              (reference.versionId ?? null) !== (body.versionId ?? null)
            )
              throw new PptdError(
                'TARGET_NOT_FOUND',
                'The selected presentation occurrence has changed.',
              );
          } else if (body.versionId !== undefined)
            throw new PptdError(
              'INVALID_REQUEST',
              'A pinned selection requires its presentation and occurrence.',
            );
          const page =
            typeof body.versionId === 'string'
              ? (await store.readPageVersion(body.pageId, body.versionId)).page
              : store.readPage(body.pageId);
          if (ids.some((id) => !page.data.elements.some((element) => element.elementId === id))) {
            throw new PptdError('TARGET_NOT_FOUND', 'Selected element no longer exists.');
          }
        }
        selections.commit(reservation, {
          pageId: body.pageId,
          elementIds: ids,
          ...(typeof body.clientId === 'string' ? { clientId: body.clientId } : {}),
          ...(typeof body.presentationId === 'string'
            ? {
                presentationId: body.presentationId,
                occurrenceId: String(body.occurrenceId),
                ...(typeof body.versionId === 'string' ? { versionId: body.versionId } : {}),
                readOnly: typeof body.versionId === 'string' || !store.getSnapshot().writable,
              }
            : {}),
        });
        return json(res, 200, selections.read());
      }
      if (route === '/render' || route === '/export') {
        for (const key of ['pageId', 'occurrenceId'])
          if (
            body[key] !== undefined &&
            (typeof body[key] !== 'string' ||
              !body[key] ||
              body[key].length > 512 ||
              body[key].includes('\0'))
          )
            throw new PptdError('INVALID_REQUEST', `${key} must be a bounded nonempty string.`);
        const previewScope =
          body.previewScope === undefined ? undefined : parseRenderScope(body.previewScope);
        if (
          previewScope &&
          (route !== '/render' ||
            body.presentationId != null ||
            body.includeCut === true ||
            body.occurrenceId !== undefined ||
            (body.pageId !== undefined && body.pageId !== previewScope.pageId))
        )
          throw new PptdError(
            'INVALID_REQUEST',
            'Render the exact saved main slide for a preview scope.',
          );
        if (body.includeHidden !== undefined && typeof body.includeHidden !== 'boolean')
          throw new PptdError('INVALID_REQUEST', 'includeHidden must be a boolean.');
        if (body.includeCut !== undefined && typeof body.includeCut !== 'boolean')
          throw new PptdError('INVALID_REQUEST', 'includeCut must be a boolean.');
        await store.refreshExternal();
        if (
          body.presentationId !== undefined &&
          body.presentationId !== null &&
          typeof body.presentationId !== 'string'
        )
          throw new PptdError('INVALID_REQUEST', 'presentationId must be a string or null.');
        const snapshot = await presentationSnapshot(
          store.getSnapshot(),
          typeof body.presentationId === 'string' ? body.presentationId : null,
          (pageId, versionId) => store.readPageVersion(pageId, versionId),
        );
        const format = route === '/render' ? 'png' : body.format;
        if (!['pptx', 'pdf', 'png'].includes(String(format)))
          throw new PptdError('INVALID_REQUEST', 'format must be pptx, pdf or png.');
        return json(
          res,
          200,
          await exports.create(snapshot, {
            format: format as 'pptx' | 'pdf' | 'png',
            previewScope,
            pageId: typeof body.pageId === 'string' ? body.pageId : undefined,
            occurrenceId: typeof body.occurrenceId === 'string' ? body.occurrenceId : undefined,
            expectedVersionId: expectedExportVersion(body.expectedVersionId),
            includeHidden: body.includeHidden === true,
            includeCut: body.includeCut === true,
            writeToProject: store.getSnapshot().writable,
            serverUrl: addressUrl(),
          }),
        );
      }
      if (route === '/checkpoint') {
        if (typeof body.message !== 'string' || !body.message.trim())
          throw new PptdError('INVALID_REQUEST', 'Commit message is required.');
        return json(res, 200, await checkpoint(root, await store.getSnapshot(), body.message));
      }
      return json(res, 404, { message: 'Unknown Huandeng endpoint.' });
    } catch (error) {
      const issue = error as Error & { code?: string; details?: unknown; report?: unknown };
      const status =
        issue.code === 'TARGET_NOT_FOUND'
          ? 404
          : ['REVISION_CONFLICT', 'UNDO_CONFLICT', 'REQUEST_ID_REUSE', 'WRITER_LOCKED'].includes(
                issue.code ?? '',
              )
            ? 409
            : issue.code === 'READ_ONLY'
              ? 403
              : issue.code
                ? 400
                : 500;
      json(res, status, {
        code: issue.code ?? 'INTERNAL_ERROR',
        message: issue.message,
        details: issue.details,
        report: issue.report,
      });
    }
  });
}
