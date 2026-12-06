import { createHash, randomUUID } from 'node:crypto';
import type {
  EditorControlClient,
  EditorControlDelivery,
  EditorControlReceipt,
  EditorControlRequest,
  EditorControlState,
} from './editor-control-types';
import { PptdError } from './types';

const ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const CLIENT_TTL = 30_000;
const EXECUTION_TTL = 180_000;
const MAX_PAYLOAD_BYTES = 40 * 1024 * 1024;
const MAX_RETAINED_BYTES = 64 * 1024 * 1024;
const MAX_RECORDS = 4096;

interface Registration extends EditorControlClient {
  token: string;
  instanceId: string;
  leaseId: string;
}

interface Pending {
  digest: string;
  owner: string;
  request?: EditorControlRequest;
  leaseId: string;
  deliveryId?: string;
  receipt: EditorControlReceipt;
  resultBytes: number;
  waiters: Set<() => void>;
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new PptdError('INVALID_REQUEST', `${label} must be an object.`);
  return value as Record<string, unknown>;
}
function id(value: unknown, label: string): string {
  if (typeof value !== 'string' || !ID.test(value))
    throw new PptdError('INVALID_REQUEST', `Invalid ${label}.`);
  return value;
}
function exact(value: Record<string, unknown>, fields: string[]): void {
  if (Object.keys(value).some((key) => !fields.includes(key)))
    throw new PptdError('INVALID_REQUEST', 'Unexpected editor control field.');
}
function encode(value: unknown, limit: number): string {
  const serialized = JSON.stringify(value);
  if (serialized === undefined || Buffer.byteLength(serialized) > limit)
    throw new PptdError('INVALID_REQUEST', 'Editor control payload exceeds its byte limit.');
  return serialized;
}
function hash(value: unknown): string {
  return createHash('sha256').update(encode(value, MAX_PAYLOAD_BYTES)).digest('hex');
}
function state(value: unknown): EditorControlState {
  const result = object(value, 'state');
  encode(result, 256 * 1024);
  return structuredClone(result);
}

/**
 * One project/epoch, explicit live renderer, authenticated owner, at-most-once delivery.
 * Lost delivery/result is indeterminate; a retry never silently executes a second time.
 */
export class EditorControl {
  private clients = new Map<string, Registration>();
  private requests = new Map<string, Pending>();
  private retainedBytes = 0;
  private deliveries = new Map<string, () => void>();
  private closed = false;

  constructor(
    readonly deckId: string,
    readonly epoch: string,
    private validate: (value: unknown) => EditorControlRequest['command'],
    private now: () => number = Date.now,
  ) {}

  register(token: string, input: unknown) {
    this.prune();
    const body = object(input, 'registration');
    exact(body, ['clientId', 'instanceId', 'deckId', 'commands', 'state', 'leaseId']);
    const clientId = id(body.clientId, 'clientId');
    const instanceId = id(body.instanceId, 'instanceId');
    if (body.deckId !== this.deckId)
      throw new PptdError('REVISION_CONFLICT', 'Editor registration belongs to another Project.');
    if (
      !Array.isArray(body.commands) ||
      body.commands.length > 256 ||
      !body.commands.every((value) => typeof value === 'string' && ID.test(value)) ||
      new Set(body.commands).size !== body.commands.length
    )
      throw new PptdError('INVALID_REQUEST', 'commands must be a bounded distinct command list.');
    const old = this.clients.get(clientId);
    if (old && old.token !== token && old.leaseId !== body.leaseId)
      throw new PptdError('REVISION_CONFLICT', 'Editor client ID is owned by another session.');
    if (!old && this.clients.size >= 32)
      throw new PptdError('INVALID_REQUEST', 'Too many active editor clients.');
    // Validate the complete replacement before invalidating any admitted work.
    const nextState = state(body.state);
    const sameInstance = old?.instanceId === instanceId;
    if (old && !sameInstance) this.invalidate(old, 'The editor renderer was replaced.');
    const leaseId = sameInstance ? old.leaseId : randomUUID();
    const now = this.now();
    const registration: Registration = {
      clientId,
      instanceId,
      token,
      leaseId,
      deckId: this.deckId,
      epoch: this.epoch,
      commands: [...body.commands] as string[],
      state: nextState,
      lastSeenAt: now,
      expiresAt: now + CLIENT_TTL,
    };
    this.clients.set(clientId, registration);
    return { clientId, leaseId, epoch: this.epoch, expiresAt: registration.expiresAt };
  }

  heartbeat(token: string, input: unknown) {
    const body = object(input, 'heartbeat');
    exact(body, ['clientId', 'leaseId', 'state', 'commands']);
    const client = this.owned(token, body.clientId, body.leaseId);
    const nextState = body.state === undefined ? undefined : state(body.state);
    if (body.commands !== undefined) {
      if (
        !Array.isArray(body.commands) ||
        body.commands.length > 256 ||
        !body.commands.every((value) => typeof value === 'string' && ID.test(value)) ||
        new Set(body.commands).size !== body.commands.length
      )
        throw new PptdError('INVALID_REQUEST', 'Invalid editor command list.');
    }
    if (nextState !== undefined) client.state = nextState;
    if (body.commands !== undefined) client.commands = [...body.commands] as string[];
    client.lastSeenAt = this.now();
    client.expiresAt = client.lastSeenAt + CLIENT_TTL;
    return { expiresAt: client.expiresAt };
  }

  unregister(token: string, input: unknown) {
    const body = object(input, 'unregister');
    exact(body, ['clientId', 'leaseId']);
    const client = this.owned(token, body.clientId, body.leaseId);
    this.invalidate(client, 'The editor disconnected.');
    this.clients.delete(client.clientId);
    return { disconnected: true };
  }

  list(): EditorControlClient[] {
    this.prune();
    return [...this.clients.values()].map(
      ({ token: _token, leaseId: _lease, instanceId: _instance, ...client }) =>
        structuredClone(client),
    );
  }

  submit(owner: string, input: unknown): EditorControlReceipt {
    this.prune();
    const body = object(input, 'request');
    exact(body, ['requestId', 'deckId', 'epoch', 'clientId', 'command', 'expected']);
    const requestId = id(body.requestId, 'requestId');
    const clientId = id(body.clientId, 'clientId');
    if (body.deckId !== this.deckId || body.epoch !== this.epoch)
      throw new PptdError(
        'REVISION_CONFLICT',
        'The Project or writer epoch changed. Read current clients before issuing a new request.',
      );
    const command = this.validate(body.command);
    const request: EditorControlRequest = {
      requestId,
      clientId,
      deckId: this.deckId,
      epoch: this.epoch,
      command,
    };
    if (body.expected !== undefined) {
      const expected = object(body.expected, 'expected');
      exact(expected, ['pageId', 'pageRevision']);
      if (
        expected.pageId !== undefined &&
        expected.pageId !== null &&
        typeof expected.pageId !== 'string'
      )
        throw new PptdError('INVALID_REQUEST', 'expected.pageId must be a string or null.');
      if (expected.pageRevision !== undefined && typeof expected.pageRevision !== 'string')
        throw new PptdError('INVALID_REQUEST', 'expected.pageRevision must be a string.');
      request.expected = expected;
    }
    const digest = hash(request);
    const previous = this.requests.get(requestId);
    if (previous) {
      if (previous.owner !== owner || previous.digest !== digest)
        throw new PptdError(
          'REQUEST_ID_REUSE',
          'Reuse requestId only with the identical request and client identity.',
        );
      return structuredClone(previous.receipt);
    }
    const client = this.clients.get(clientId);
    if (!client)
      throw new PptdError(
        'TARGET_NOT_FOUND',
        'The explicit editor client is not connected. Read /editor/clients.',
      );
    if (!client.commands.includes(command.type))
      throw new PptdError(
        'INVALID_REQUEST',
        'This editor does not advertise the requested command.',
      );
    if (this.requests.size >= MAX_RECORDS)
      throw new PptdError(
        'INVALID_REQUEST',
        'Editor receipt limit reached for this writer epoch. Reopen the Project after resolving pending commands.',
      );
    const pendingCount = [...this.requests.values()].filter(
      (value) => value.receipt.status === 'queued' || value.receipt.status === 'running',
    );
    if (
      pendingCount.length >= 128 ||
      pendingCount.filter((value) => value.receipt.clientId === clientId).length >= 16
    )
      throw new PptdError('INVALID_REQUEST', 'Editor command queue is full.');
    // Retain large input only while waiting for a single authenticated delivery.
    const queuedBytes = [...this.requests.values()].reduce(
      (total, value) =>
        total + (value.request ? Buffer.byteLength(JSON.stringify(value.request)) : 0),
      0,
    );
    if (queuedBytes + Buffer.byteLength(JSON.stringify(request)) > MAX_RETAINED_BYTES)
      throw new PptdError('INVALID_REQUEST', 'Editor pending payload budget reached.');
    const receipt: EditorControlReceipt = {
      requestId,
      clientId,
      epoch: this.epoch,
      commandType: command.type,
      status: 'queued',
      submittedAt: this.now(),
    };
    this.requests.set(requestId, {
      digest,
      owner,
      request: structuredClone(request),
      leaseId: client.leaseId,
      receipt,
      resultBytes: 0,
      waiters: new Set(),
    });
    this.deliveries.get(client.leaseId)?.();
    return structuredClone(receipt);
  }

  async next(
    token: string,
    clientId: unknown,
    leaseId: unknown,
    signal?: AbortSignal,
  ): Promise<EditorControlDelivery | null> {
    const ready = this.claim(token, clientId, leaseId);
    if (ready) return ready;
    const client = this.owned(token, clientId, leaseId);
    if (this.deliveries.has(client.leaseId))
      throw new PptdError(
        'INVALID_REQUEST',
        'Only one command receiver may wait for this renderer.',
      );
    await new Promise<void>((resolve) => {
      let done = false;
      const wake = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', wake);
        this.deliveries.delete(client.leaseId);
        resolve();
      };
      const timer = setTimeout(wake, 10_000);
      timer.unref?.();
      this.deliveries.set(client.leaseId, wake);
      signal?.addEventListener('abort', wake, { once: true });
      if (signal?.aborted) wake();
    });
    if (signal?.aborted) return null;
    return this.claim(token, clientId, leaseId);
  }

  claim(token: string, clientId: unknown, leaseId: unknown): EditorControlDelivery | null {
    const client = this.owned(token, clientId, leaseId);
    if (
      [...this.requests.values()].some(
        (value) => value.receipt.clientId === client.clientId && value.receipt.status === 'running',
      )
    )
      return null;
    const pending = [...this.requests.values()].find(
      (value) => value.leaseId === client.leaseId && value.receipt.status === 'queued',
    );
    if (!pending?.request) return null;
    const deliveryId = randomUUID();
    const delivery = { ...structuredClone(pending.request), deliveryId };
    pending.request = undefined;
    pending.deliveryId = deliveryId;
    pending.receipt.status = 'running';
    pending.receipt.startedAt = this.now();
    return delivery;
  }

  complete(token: string, input: unknown) {
    const body = object(input, 'result');
    exact(body, ['clientId', 'leaseId', 'requestId', 'deliveryId', 'result', 'state', 'error']);
    const client = this.owned(token, body.clientId, body.leaseId);
    const pending = this.requests.get(id(body.requestId, 'requestId'));
    if (!pending || pending.leaseId !== client.leaseId || pending.deliveryId !== body.deliveryId)
      throw new PptdError(
        'REVISION_CONFLICT',
        'This acknowledgement does not own the command delivery.',
      );
    const resultState = state(body.state);
    const error = body.error === undefined ? undefined : object(body.error, 'error');
    if (
      error &&
      (typeof error.code !== 'string' ||
        error.code.length > 100 ||
        typeof error.message !== 'string' ||
        error.message.length > 2000)
    )
      throw new PptdError('INVALID_REQUEST', 'Invalid editor error result.');
    const result = { result: body.result ?? null, state: resultState, ...(error ? { error } : {}) };
    const resultText = encode(result, MAX_PAYLOAD_BYTES);
    const digest = createHash('sha256').update(resultText).digest('hex');
    if (pending.receipt.status === 'succeeded' || pending.receipt.status === 'failed') {
      if (pending.receipt.resultDigest !== digest)
        throw new PptdError(
          'REQUEST_ID_REUSE',
          'Command result retry differs from the saved acknowledgement.',
        );
      return { acknowledged: true, requestId: pending.receipt.requestId };
    }
    if (pending.receipt.status !== 'running')
      throw new PptdError(
        'REVISION_CONFLICT',
        'This command has no live delivery; reconcile its observed effects.',
      );
    Object.assign(pending.receipt, {
      status: error ? 'failed' : 'succeeded',
      completedAt: this.now(),
      result: result.result,
      state: resultState,
      resultDigest: digest,
      ...(error ? { error: { code: error.code, message: error.message } } : {}),
    });
    client.state = resultState;
    pending.resultBytes = Buffer.byteLength(resultText);
    this.retainedBytes += pending.resultBytes;
    this.expireLargeResults();
    this.wake(pending);
    return { acknowledged: true, requestId: pending.receipt.requestId };
  }

  read(owner: string, requestId: unknown): EditorControlReceipt {
    this.prune();
    const pending = this.requests.get(id(requestId, 'requestId'));
    if (!pending || pending.owner !== owner)
      throw new PptdError('TARGET_NOT_FOUND', 'No editor receipt for this caller and requestId.');
    return structuredClone(pending.receipt);
  }

  async wait(
    owner: string,
    requestId: string,
    milliseconds = 10_000,
  ): Promise<EditorControlReceipt> {
    const receipt = this.read(owner, requestId);
    if (receipt.status !== 'queued' && receipt.status !== 'running') return receipt;
    const pending = this.requests.get(requestId);
    if (!pending) return receipt;
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        pending.waiters.delete(finish);
        resolve();
      };
      const timer = setTimeout(finish, Math.min(20_000, Math.max(0, milliseconds)));
      timer.unref?.();
      pending.waiters.add(finish);
    });
    return this.read(owner, requestId);
  }

  close() {
    this.closed = true;
    for (const client of this.clients.values()) this.invalidate(client, 'The writer stopped.');
    this.clients.clear();
  }

  private owned(token: string, clientId: unknown, leaseId: unknown): Registration {
    this.prune();
    const client = this.clients.get(id(clientId, 'clientId'));
    if (!client || client.token !== token || client.leaseId !== leaseId)
      throw new PptdError(
        'REVISION_CONFLICT',
        'The editor registration expired or belongs to another renderer.',
      );
    return client;
  }

  private wake(pending: Pending) {
    for (const waiter of [...pending.waiters]) waiter();
  }

  private invalidate(client: Registration, message: string) {
    this.deliveries.get(client.leaseId)?.();
    for (const pending of this.requests.values()) {
      if (
        pending.leaseId !== client.leaseId ||
        !['queued', 'running'].includes(pending.receipt.status)
      )
        continue;
      const delivered = pending.receipt.status === 'running';
      pending.request = undefined;
      Object.assign(pending.receipt, {
        status: delivered ? 'indeterminate' : 'failed',
        completedAt: this.now(),
        error: { code: delivered ? 'EDITOR_DELIVERY_UNKNOWN' : 'EDITOR_DISCONNECTED', message },
      });
      this.wake(pending);
    }
  }

  private prune() {
    if (this.closed) throw new PptdError('TARGET_NOT_FOUND', 'The writer is closed.');
    const now = this.now();
    for (const [key, client] of this.clients) {
      if (client.expiresAt <= now) {
        this.invalidate(
          client,
          'The editor heartbeat expired; inspect the document before retrying with a new identity.',
        );
        this.clients.delete(key);
      }
    }
    for (const pending of this.requests.values()) {
      if (
        pending.receipt.status === 'running' &&
        now - (pending.receipt.startedAt ?? now) >= EXECUTION_TTL
      ) {
        Object.assign(pending.receipt, {
          status: 'indeterminate',
          completedAt: now,
          error: {
            code: 'EDITOR_EXECUTION_UNKNOWN',
            message:
              'The editor did not acknowledge within its execution window. Inspect state; this request will not execute again.',
          },
        });
        this.wake(pending);
      }
    }
  }

  private expireLargeResults() {
    for (const pending of this.requests.values()) {
      if (this.retainedBytes <= MAX_RETAINED_BYTES) break;
      if (pending.resultBytes === 0) continue;
      this.retainedBytes -= pending.resultBytes;
      pending.resultBytes = 0;
      delete pending.receipt.result;
      delete pending.receipt.state;
      pending.receipt.resultExpired = true;
    }
  }
}
