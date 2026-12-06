import fs from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { resolveProjectEntry } from './project-entry.cjs';
import {
  discoveryFiles,
  loopbackOrigin,
  projectKey,
  readDiscoveryRecord,
} from './session-files.cjs';
import type {
  DeckSnapshot,
  TransactionPreview,
  TransactionRequest,
  TransactionResult,
} from './types.ts';

export { runtimeRoot } from './session-files.cjs';

export function queryPath(endpoint: string, options: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && value !== null) params.set(key, String(value));
  }
  return `${endpoint}${params.size ? `?${params}` : ''}`;
}

export interface SessionDiscovery {
  entry: string;
  url: string;
  pid: number;
  epoch: string;
  protocol: 2;
  capabilities?: string[];
  agentToken: string;
  launcherToken: string;
}

type SessionTarget = { entry?: string; url?: string };
type SessionQuery = SessionTarget & { includeReaders?: boolean };

async function withSessionRecord<T>(
  options: SessionQuery,
  accept: (record: SessionDiscovery, entry?: string) => T | Promise<T>,
): Promise<T> {
  const entry = options.entry ? await resolveProjectEntry(options.entry) : undefined;
  const url = options.url ? loopbackOrigin(options.url) : undefined;
  let rejected: unknown;
  const attempted = new Set<string>();
  const deadline = Date.now() + 5000;
  for (let attempt = 0; attempt < 40 && Date.now() < deadline; attempt++) {
    for (const file of await discoveryFiles({
      entry,
      url,
      includeReaders: options.includeReaders,
    })) {
      let record: SessionDiscovery;
      try {
        record = (await readDiscoveryRecord(file)) as SessionDiscovery;
        if (
          record.protocol !== 2 ||
          typeof record.epoch !== 'string' ||
          !record.epoch ||
          !Number.isSafeInteger(record.pid) ||
          record.pid <= 0 ||
          typeof record.agentToken !== 'string' ||
          typeof record.launcherToken !== 'string' ||
          !/^[A-Za-z0-9_-]{43}$/.test(record.agentToken) ||
          !/^[A-Za-z0-9_-]{43}$/.test(record.launcherToken) ||
          (url && loopbackOrigin(record.url) !== url)
        )
          continue;
        loopbackOrigin(record.url);
        if (entry && projectKey(await fs.realpath(record.entry)) !== projectKey(entry)) continue;
      } catch {
        continue;
      }
      const identity = JSON.stringify([
        record.entry,
        record.url,
        record.pid,
        record.epoch,
        record.agentToken,
        record.launcherToken,
      ]);
      if (Date.now() >= deadline) break;
      if (attempted.has(identity)) continue;
      try {
        return await accept(record, entry);
      } catch (error) {
        rejected ??= error;
        const failure = error as { name?: string; status?: number } | null;
        const transient =
          error instanceof TypeError ||
          failure?.name === 'TimeoutError' ||
          (typeof failure?.status === 'number' && failure.status >= 500);
        if (!transient) attempted.add(identity);
      }
    }
    if (attempt < 39) await delay(25);
  }
  if (url && rejected instanceof Error) throw rejected;
  throw new Error(
    'No authenticated local session for this Project. Open it in the current HUANDENG Editor.',
    { cause: rejected },
  );
}

export function readSessionDiscovery(options: SessionQuery): Promise<SessionDiscovery> {
  return withSessionRecord(options, (record) => record);
}

export class HuandengClient {
  capabilities: string[] = [];
  constructor(
    readonly url: string,
    private token = '',
    private epoch?: string,
  ) {
    loopbackOrigin(url);
  }

  async authorizationHeaders(): Promise<Record<string, string>> {
    if (!this.token) {
      const record = await readSessionDiscovery({ url: this.url });
      this.token = record.agentToken;
      this.epoch = record.epoch;
    }
    return { 'x-huandeng-token': this.token };
  }

  async request<T>(endpoint: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const response = await fetch(`${this.url.replace(/\/$/, '')}/__pptd${endpoint}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json',
        ...(await this.authorizationHeaders()),
      },
      redirect: 'error',
      signal,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    if (!response.ok) {
      const error = Object.assign(
        new Error(data.message ?? data.error ?? response.statusText),
        data,
        { status: response.status },
      );
      throw error;
    }
    return data as T;
  }

  async session(signal?: AbortSignal): Promise<DeckSnapshot> {
    const { sessionToken, ...snapshot } = await this.request<
      DeckSnapshot & { sessionToken: string }
    >('/session', undefined, signal);
    this.token = sessionToken;
    this.capabilities = Array.isArray(snapshot.capabilities)
      ? snapshot.capabilities.filter((value): value is string => typeof value === 'string')
      : [];
    if (this.epoch && this.epoch !== snapshot.epoch)
      throw new Error('The local writer restarted. Reconnect to the selected Project.');
    return snapshot;
  }

  apply(request: TransactionRequest, previewHash?: string): Promise<TransactionResult> {
    return previewHash === undefined
      ? this.request('/transactions', request)
      : this.request('/proposals/apply', { transaction: request, previewHash });
  }

  preview(request: TransactionRequest): Promise<TransactionPreview> {
    return this.request('/proposals/preview', { transaction: request });
  }
}

async function authenticateSession(record: SessionDiscovery, entry?: string) {
  const client = new HuandengClient(record.url, record.agentToken, record.epoch);
  const snapshot = await client.session(AbortSignal.timeout(5000));
  const actual = await fs.realpath(snapshot.entry);
  if (projectKey(entry ?? (await fs.realpath(record.entry))) !== projectKey(actual))
    throw new Error('The active session belongs to a different document.');
  return {
    client,
    entry: actual,
    epoch: record.epoch,
    deckId: snapshot.deckId,
    writable: snapshot.writable,
    title: snapshot.title,
    capabilities: client.capabilities,
  };
}

function connectSession(options: SessionTarget) {
  if (!options.entry && !options.url)
    throw new Error('Pass --entry path/to/deck.pptd or --url for the intended local Project.');
  return withSessionRecord(options, authenticateSession);
}

export async function connectClient(options: SessionTarget): Promise<HuandengClient> {
  return (await connectSession(options)).client;
}

export async function bindMcpClient(options: SessionTarget) {
  const initial = await connectSession(options);
  if (!options.entry || options.url || !initial.writable) return () => initial.client;
  const target = { entry: initial.entry, includeReaders: false };
  let current = initial;
  return async () => {
    const next = await withSessionRecord(target, (record, entry) =>
      record.epoch === current.epoch && record.url === current.client.url
        ? current
        : authenticateSession(record, entry),
    );
    if (next.deckId !== initial.deckId || projectKey(next.entry) !== projectKey(initial.entry))
      throw new Error(
        'The Project identity changed. Reconnect explicitly to the intended Project.',
      );
    if (!next.writable) throw new Error('Open this Project in writable mode to resume the Agent.');
    current = next;
    return current.client;
  };
}

export async function discoverProjects() {
  const files = await discoveryFiles({ includeReaders: true });
  const projects = [];
  for (let offset = 0; offset < files.length; offset += 8) {
    const batch = await Promise.all(
      files.slice(offset, offset + 8).map(async (file) => {
        try {
          const record = (await readDiscoveryRecord(file)) as SessionDiscovery;
          if (
            record.protocol !== 2 ||
            typeof record.entry !== 'string' ||
            typeof record.agentToken !== 'string' ||
            !/^[A-Za-z0-9_-]{43}$/.test(record.agentToken)
          )
            return undefined;
          loopbackOrigin(record.url);
          const { client, ...project } = await authenticateSession(record);
          return { ...project, url: client.url };
        } catch {
          return undefined;
        }
      }),
    );
    projects.push(...batch.filter((project) => project !== undefined));
  }
  return projects.sort((a, b) => a.entry.localeCompare(b.entry));
}
