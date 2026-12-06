import type {
  ResourceRequest,
  ResourceTicket,
  SessionCapability,
} from '../../pptd/session-authority';

import {
  invalidateResourceUrls,
  resourceRefreshRevision,
  resourceRenewalDelay,
} from './pptd-resource-refresh';

declare global {
  interface Window {
    __HUANDENG_EXPORT_AUTH__?: SessionCapability;
  }
}

class ProjectSessionError extends Error {}

let current: Promise<SessionCapability> | undefined;
const resources = new Map<string, ResourceTicket>();
const resourceDefaults = new Map<string, string>();
const resourceMisses = new Map<string, { attempts: number; retryAt: number }>();
const resourceLimit = 8192;
let generation = 0;
let resourceAbort = new AbortController();
let resourceActive = true;
let resourceApi: string | undefined;
let sessionApi: string | undefined;
const resourceRequests = new Map<
  string,
  { request: ResourceRequest; state: 'queued' | 'pending' | 'failed' }
>();
let resourceFlushScheduled = false;
let resourceFlushRunning = false;
let resourceRefillBlocked = false;
const resourcePurpose = (value: ResourceRequest) =>
  JSON.stringify([value.route, value.path, value.size]);
let renewing: ReturnType<typeof setTimeout> | undefined;
const resourceKey = (value: ResourceRequest) =>
  JSON.stringify([value.route, value.path, value.size, value.revision]);

async function readCapability(api: string): Promise<SessionCapability> {
  if (typeof window === 'undefined')
    throw new ProjectSessionError('Open the Project through HUANDENG.');
  if (window.__HUANDENG_EXPORT_AUTH__) return window.__HUANDENG_EXPORT_AUTH__;
  if (window.huandengDesktop?.session)
    return { ...(await window.huandengDesktop.session()), role: 'ui' as const };
  const storageKey = `huandeng:session:${window.location.origin}`;
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  const ticket = fragment.get('huandeng-launch');
  if (ticket) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    const response = await fetch(`${api}/auth/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticket }),
      cache: 'no-store',
      redirect: 'error',
    });
    if (!response.ok)
      throw new ProjectSessionError(
        'This launch link expired. Open the Project from HUANDENG again.',
      );
    const capability = (await response.json()) as SessionCapability;
    window.sessionStorage.setItem(storageKey, JSON.stringify(capability));
    return capability;
  }
  try {
    const saved = JSON.parse(
      window.sessionStorage.getItem(storageKey) ?? 'null',
    ) as SessionCapability | null;
    if (saved?.token && saved.expiresAt > Date.now()) return saved;
    window.sessionStorage.removeItem(storageKey);
  } catch {}
  throw new ProjectSessionError(
    'Open this Project from HUANDENG or run huandeng open to establish a local session.',
  );
}

function requestCapability(api: string): Promise<SessionCapability> {
  const started = generation;
  const pending = readCapability(api)
    .then((capability) => {
      if (started !== generation) throw new Error('The Project session was closed.');
      return capability;
    })
    .catch((error: unknown) => {
      if (current === pending) current = undefined;
      throw error;
    });
  sessionApi = api;
  current = pending;
  return pending;
}

export async function sessionCapability(api: string): Promise<SessionCapability> {
  const started = generation;
  const pending = sessionApi === api && current ? current : requestCapability(api);
  let capability = await pending;
  if (started !== generation) throw new Error('The Project session was closed.');
  if (
    !window.__HUANDENG_EXPORT_AUTH__ &&
    window.huandengDesktop?.session &&
    capability.expiresAt <= Date.now() + 60_000
  ) {
    if (current === pending) requestCapability(api);
    capability = await (current ?? requestCapability(api));
  }
  if (started !== generation) throw new Error('The Project session was closed.');
  if (
    !capability.token ||
    !Number.isFinite(capability.expiresAt) ||
    capability.expiresAt <= Date.now()
  ) {
    current = undefined;
    try {
      window.sessionStorage?.removeItem(`huandeng:session:${window.location.origin}`);
    } catch {}
    throw new ProjectSessionError(
      'This Project session expired. Reopen the Project through HUANDENG.',
    );
  }
  return capability;
}

function cachedResource(key: string): ResourceTicket | undefined {
  const ticket = resources.get(key);
  if (ticket) {
    resources.delete(key);
    resources.set(key, ticket);
  }
  return ticket;
}

function selectResource(request: ResourceRequest): void {
  const purpose = resourcePurpose(request);
  resourceDefaults.delete(purpose);
  resourceDefaults.set(purpose, resourceKey(request));
  while (resourceDefaults.size > resourceLimit)
    resourceDefaults.delete(resourceDefaults.keys().next().value as string);
}

function cacheResource(ticket: ResourceTicket): void {
  const key = resourceKey(ticket);
  resources.delete(key);
  resources.set(key, ticket);
  while (resources.size > resourceLimit) {
    const oldest = resources.entries().next().value;
    if (!oldest) break;
    const [oldKey, oldTicket] = oldest;
    resources.delete(oldKey);
    const purpose = resourcePurpose(oldTicket);
    if (resourceDefaults.get(purpose) === oldKey) resourceDefaults.delete(purpose);
  }
}

function resetResourceFailures(): void {
  resourceRefillBlocked = false;
  for (const [key, item] of resourceRequests)
    if (item.state === 'failed') resourceRequests.delete(key);
}

function scheduleResourceRefill(api: string): void {
  if (!resourceActive || resourceRefillBlocked || resourceFlushScheduled || resourceFlushRunning)
    return;
  if (![...resourceRequests.values()].some((item) => item.state === 'queued')) return;
  const started = generation;
  resourceFlushScheduled = true;
  queueMicrotask(() => {
    if (started !== generation) return;
    resourceFlushScheduled = false;
    if (!resourceActive || resourceRefillBlocked || resourceFlushRunning) return;
    const pending = [...resourceRequests.entries()]
      .filter(([, item]) => item.state === 'queued')
      .slice(0, 900);
    if (!pending.length) return;
    resourceFlushRunning = true;
    for (const [, item] of pending) item.state = 'pending';
    void requestResources(
      api,
      pending.map(([, item]) => item.request),
      started,
    )
      .then(
        (changed) => {
          if (started !== generation) return;
          for (const [key] of pending) resourceRequests.delete(key);
          if (changed) invalidateResourceUrls();
          scheduleRenewal(api, started);
        },
        () => {
          if (started !== generation) return;
          resourceRefillBlocked = true;
          for (const [, item] of pending) item.state = 'failed';
        },
      )
      .finally(() => {
        if (started !== generation) return;
        resourceFlushRunning = false;
        scheduleResourceRefill(api);
      });
  });
}

function refillResource(request: ResourceRequest): void {
  if (!resourceActive || !resourceApi || resourceRefillBlocked) return;
  const key = resourceKey(request);
  if ((resourceMisses.get(key)?.retryAt ?? 0) > Date.now()) return;
  if (!resourceRequests.has(key) && resourceRequests.size < resourceLimit)
    resourceRequests.set(key, { request, state: 'queued' });
  scheduleResourceRefill(resourceApi);
}

function scheduleRenewal(api: string, started = generation, retryDelay?: number): void {
  if (
    !resourceActive ||
    resourceRefillBlocked ||
    started !== generation ||
    !resources.size ||
    renewing
  )
    return;
  renewing = setTimeout(
    () => {
      renewing = undefined;
      if (!resourceActive || started !== generation) return;
      const requests = [...resources.values()].map(({ route, path, revision, size }) => ({
        route,
        path,
        revision,
        size,
      }));
      void requestResources(api, requests, started).then(
        () => scheduleRenewal(api, started),
        (error: unknown) => {
          if (started !== generation) return;
          if (error instanceof ProjectSessionError) resourceRefillBlocked = true;
          else scheduleRenewal(api, started, 60_000);
        },
      );
    },
    retryDelay ?? resourceRenewalDelay([...resources.values()].map((item) => item.expiresAt)),
  );
}

export function startProjectResources(api: string): void {
  if (resourceApi && resourceApi !== api) stopProjectResources();
  resourceApi = api;
  resourceActive = true;
  resetResourceFailures();
  scheduleResourceRefill(api);
  scheduleRenewal(api);
}

export function stopProjectResources(): void {
  generation++;
  resourceActive = false;
  resourceApi = undefined;
  resourceAbort.abort();
  resourceAbort = new AbortController();
  if (renewing) clearTimeout(renewing);
  renewing = undefined;
  resources.clear();
  resourceDefaults.clear();
  resourceMisses.clear();
  resourceRequests.clear();
  resourceFlushScheduled = false;
  resourceFlushRunning = false;
  resourceRefillBlocked = false;
  current = undefined;
  sessionApi = undefined;
}

export async function sessionHeaders(api: string): Promise<Record<string, string>> {
  return { 'x-huandeng-token': (await sessionCapability(api)).token };
}

export function resourceUrl(url: string, revision?: string | null): string {
  if (!url.startsWith('/') || url.startsWith('//')) return url;
  const parsed = new URL(url, 'http://127.0.0.1');
  const marker = parsed.pathname.indexOf('/__pptd');
  if (marker < 0) return url;
  const route = parsed.pathname.slice(marker + '/__pptd'.length);
  const request = {
    route,
    path: parsed.searchParams.get('path') ?? undefined,
    size: parsed.searchParams.get('size') ?? undefined,
    revision: revision ?? parsed.searchParams.get('revision') ?? undefined,
  };
  const key = request.revision
    ? resourceKey(request)
    : (resourceDefaults.get(resourcePurpose(request)) ?? resourceKey(request));
  const candidate = cachedResource(key);
  if (candidate && candidate.expiresAt > Date.now())
    parsed.searchParams.set('ticket', candidate.ticket);
  else {
    const [route, path, size, revision] = JSON.parse(key) as [
      string,
      string | null,
      string | null,
      string | null,
    ];
    refillResource({
      route,
      path: path ?? undefined,
      size: size ?? undefined,
      revision: revision ?? undefined,
    });
  }
  const refresh = resourceRefreshRevision();
  if (
    refresh &&
    /^(?:\/asset(?:-preview)?|\/project-file-preview\/image|\/exports\/[^/]+\/asset)$/.test(route)
  )
    parsed.searchParams.set('refresh', String(refresh));
  return parsed.pathname + parsed.search + parsed.hash;
}

function collect(value: unknown, found: Map<string, string | null | undefined>): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const child of value) collect(child, found);
    return;
  }
  const record = value as Record<string, unknown>;
  if (record.cutAssetRevisions && typeof record.cutAssetRevisions === 'object') {
    for (const [source, revision] of Object.entries(record.cutAssetRevisions)) {
      if (typeof revision === 'string' || (revision === null && !found.get(source)))
        found.set(source, revision);
    }
  }
  if (record.assetRevisions && typeof record.assetRevisions === 'object') {
    for (const [source, revision] of Object.entries(record.assetRevisions)) {
      if (typeof revision === 'string' && !/^https?:|^data:|^blob:/i.test(source))
        found.set(source, revision);
    }
  }
  if (
    typeof record.path === 'string' &&
    /^(?:media|assets)\//.test(record.path) &&
    (record.previewable || record.kind === 'image')
  ) {
    const revision = record.previewRevision ?? record.revision;
    found.set(
      record.path,
      typeof revision === 'string' && /^sha256:/.test(revision) ? revision : undefined,
    );
  }
  for (const [name, child] of Object.entries(record)) {
    if (
      (name === 'src' || name === 'url') &&
      typeof child === 'string' &&
      /^(?:\.?\/)?(?:media|assets)\//.test(child.replaceAll('\\', '/'))
    )
      if (!found.has(child)) found.set(child, undefined);
    if (name !== 'assetRevisions' && name !== 'cutAssetRevisions') collect(child, found);
  }
}

function exportLinks(
  value: unknown,
  visit: (record: Record<string, unknown>, key: string, route: string) => void,
): void {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const child of value) exportLinks(child, visit);
    return;
  }
  const record = value as Record<string, unknown>;
  for (const [key, child] of Object.entries(record)) {
    if (
      ['url', 'reportUrl', 'downloadUrl'].includes(key) &&
      typeof child === 'string' &&
      /^\/__pptd\/exports\/[^/]+\/(download|report)/.test(child)
    )
      visit(record, key, new URL(child, 'http://127.0.0.1').pathname.slice('/__pptd'.length));
    else exportLinks(child, visit);
  }
}

async function requestResources(
  api: string,
  requests: ResourceRequest[],
  started = generation,
): Promise<boolean> {
  const signal = resourceAbort.signal;
  const eligible = requests.filter(
    (request) => (resourceMisses.get(resourceKey(request))?.retryAt ?? 0) <= Date.now(),
  );
  let changed = false;
  for (let index = 0; index < eligible.length; index += 900) {
    if (started !== generation || signal.aborted) return false;
    const headers = await sessionHeaders(api);
    if (started !== generation || signal.aborted) return false;
    const batch = eligible.slice(index, index + 900);
    const response = await fetch(`${api}/auth/resources`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ resources: batch }),
      signal,
      cache: 'no-store',
      redirect: 'error',
    });
    if (!response.ok) {
      const message = 'The editor could not authorize project resources. Reopen the Project.';
      if (response.status === 401 || response.status === 403)
        throw new ProjectSessionError(message);
      throw new Error(message);
    }
    const tickets = (await response.json()) as ResourceTicket[];
    if (started !== generation || signal.aborted) return false;
    const byPurpose = new Map<string, ResourceTicket[]>();
    for (const item of tickets) {
      if (!item.ticket || item.expiresAt <= Date.now()) continue;
      const purpose = resourcePurpose(item);
      const matches = byPurpose.get(purpose) ?? [];
      matches.push(item);
      byPurpose.set(purpose, matches);
    }
    for (const request of batch) {
      const key = resourceKey(request);
      const purpose = resourcePurpose(request);
      const item = byPurpose
        .get(purpose)
        ?.find((candidate) => !request.revision || candidate.revision === request.revision);
      if (!item) {
        const attempts = Math.min(5, (resourceMisses.get(key)?.attempts ?? 0) + 1);
        resourceMisses.delete(key);
        resourceMisses.set(key, {
          attempts,
          retryAt: Date.now() + Math.min(60_000, 5_000 * 2 ** (attempts - 1)),
        });
        while (resourceMisses.size > resourceLimit)
          resourceMisses.delete(resourceMisses.keys().next().value as string);
        continue;
      }
      resourceMisses.delete(key);
      const resolvedKey = resourceKey(item);
      const old = resources.get(resolvedKey);
      changed ||= !old || old.ticket !== item.ticket || old.expiresAt <= Date.now();
      cacheResource(item);
      // The writer hashes an unversioned asset. Preserve that resolved identity without
      // replacing a newer selection made while this authorization was in flight.
      const selected = resourceDefaults.get(purpose);
      if (!request.revision && (selected === undefined || selected === key)) {
        resourceDefaults.delete(purpose);
        resourceDefaults.set(purpose, resolvedKey);
        while (resourceDefaults.size > resourceLimit)
          resourceDefaults.delete(resourceDefaults.keys().next().value as string);
      }
    }
  }
  return changed;
}

export async function refreshProjectResources(api: string): Promise<void> {
  resourceMisses.clear();
  resetResourceFailures();
  scheduleResourceRefill(api);
  const started = generation;
  await requestResources(
    api,
    [...resources.values()].map(({ route, path, revision, size }) => ({
      route,
      path,
      revision,
      size,
    })),
  );
  if (started === generation) invalidateResourceUrls();
}

export async function prepareResources(
  api: string,
  value: unknown,
  exportId?: string,
): Promise<void> {
  const started = generation;
  resourceApi ??= api;
  resetResourceFailures();
  const found = new Map<string, string | null | undefined>();
  collect(value, found);
  const requests: ResourceRequest[] = [];
  for (const [path, revision] of found) {
    if (revision === null) continue;
    for (const request of exportId
      ? [{ route: `/exports/${exportId}/asset`, path, revision }]
      : [
          { route: '/asset', path, revision },
          { route: '/asset-preview', path, revision, size: '320' },
          { route: '/asset-preview', path, revision, size: '640' },
        ]) {
      const cached = cachedResource(resourceKey(request));
      selectResource(request);
      if (!cached || cached.expiresAt < Date.now() + 60_000) requests.push(request);
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (
      record.kind === 'image' &&
      typeof record.path === 'string' &&
      typeof record.revision === 'string'
    )
      requests.push({
        route: '/project-file-preview/image',
        path: record.path,
        revision: record.revision,
      });
  }
  exportLinks(value, (_record, _key, route) => requests.push({ route }));
  for (const request of requests) selectResource(request);
  if (requests.length) await requestResources(api, requests, started);
  if (started !== generation) return;
  exportLinks(value, (record, key) => {
    record[key] = resourceUrl(record[key] as string);
  });
  if (!exportId) scheduleRenewal(api, started);
  scheduleResourceRefill(api);
}

export function subscribeAuthenticated(
  api: string,
  route: string,
  receive: (event: string, data: string) => void,
  onConnection: (connected: boolean) => void,
): () => void {
  const abort = new AbortController();
  let retry: ReturnType<typeof setTimeout> | undefined;
  const connect = async () => {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let retryAllowed = true;
    try {
      const response = await fetch(`${api}${route}`, {
        headers: await sessionHeaders(api),
        signal: abort.signal,
        cache: 'no-store',
        redirect: 'error',
      });
      if (response.status === 401 || response.status === 403)
        throw new ProjectSessionError(
          'This Project session expired. Reopen the Project through HUANDENG.',
        );
      if (!response.ok || !response.body) throw new Error('Event connection failed.');
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffered = '';
      onConnection(true);
      while (!abort.signal.aborted) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffered += decoder.decode(chunk.value, { stream: true }).replaceAll('\r\n', '\n');
        let end = buffered.indexOf('\n\n');
        while (end >= 0) {
          const packet = buffered.slice(0, end).split('\n');
          buffered = buffered.slice(end + 2);
          const event =
            packet
              .find((line) => line.startsWith('event:'))
              ?.slice(6)
              .trim() ?? 'message';
          const data = packet
            .filter((line) => line.startsWith('data:'))
            .map((line) => line.slice(5).trimStart())
            .join('\n');
          if (data) receive(event, data);
          end = buffered.indexOf('\n\n');
        }
        if (buffered.length > 2 * 1024 * 1024) throw new Error('Event packet exceeded its limit.');
      }
    } catch (error: unknown) {
      retryAllowed = !(error instanceof ProjectSessionError);
      if (!abort.signal.aborted) onConnection(false);
    } finally {
      await reader?.cancel().catch(() => {});
      if (!abort.signal.aborted) {
        onConnection(false);
        if (retryAllowed) retry = setTimeout(() => void connect(), 1000);
      }
    }
  };
  void connect();
  return () => {
    abort.abort();
    if (retry) clearTimeout(retry);
  };
}
