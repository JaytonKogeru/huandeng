import { createInkElement } from '../app/lib/pptd-ink';
import { type PptdElement, PptdError, type TransactionResult } from './types';

export type DrawingPoint = [number, number] | [number, number, number];
export type LiveDrawingReceipt = {
  pageId: string;
  operationId: string;
  transaction?: TransactionResult;
};
export type LiveStroke = { color: string; width: number; points: DrawingPoint[] };
export type LiveDrawing = {
  sessionId: string;
  pageId: string;
  pageRevision: string;
  strokes: LiveStroke[];
  expiresAt: number;
  status?: 'drawing' | 'finishing' | 'unresolved' | 'conflicted';
};

type DrawingScope = Pick<LiveDrawing, 'pageId' | 'pageRevision'>;
type Write =
  | { action: 'start'; scope: DrawingScope }
  | { action: 'append'; sessionId: string; stroke: LiveStroke }
  | { action: 'cancel' | 'finish'; sessionId: string };

function bad(message: string): never {
  throw new PptdError('INVALID_REQUEST', message);
}

export function readLiveDrawingWrite(body: unknown): Write {
  if (!body || typeof body !== 'object') return bad('Invalid drawing request.');
  const input = body as Record<string, unknown>;
  if (
    input.action === 'start' &&
    typeof input.pageId === 'string' &&
    input.pageId.length > 0 &&
    input.pageId.length <= 100 &&
    typeof input.pageRevision === 'string' &&
    /^sha256:[a-f0-9]{64}$/.test(input.pageRevision)
  )
    return { action: 'start', scope: { pageId: input.pageId, pageRevision: input.pageRevision } };
  const sessionId = input.sessionId;
  if (typeof sessionId !== 'string' || !/^[a-f0-9-]{36}$/.test(sessionId))
    return bad('Invalid drawing session.');
  if (input.action === 'cancel' || input.action === 'finish')
    return { action: input.action, sessionId };
  if (input.action !== 'append' || !input.stroke || typeof input.stroke !== 'object')
    return bad('Invalid drawing stroke.');
  const { color, width, points } = input.stroke as LiveStroke;
  if (
    typeof color !== 'string' ||
    !/^#[0-9a-f]{6}$/i.test(color) ||
    !Number.isFinite(width) ||
    width < 0.0005 ||
    width > 0.035 ||
    !Array.isArray(points) ||
    points.length < 2 ||
    points.length > 256 ||
    points.some(
      (p) =>
        !Array.isArray(p) ||
        (p.length !== 2 && p.length !== 3) ||
        p.some((v) => typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1),
    )
  )
    return bad(
      'Drawing strokes require a hex color, normalized width, and 2–256 normalized points.',
    );
  return { action: 'append', sessionId, stroke: { color, width, points } };
}

/** One ephemeral stream per local Project. Never writes a slide or persists a draft. */
export class LiveDrawingSession {
  private value: (LiveDrawing & { owner: string }) | null = null;
  private completed = new Map<string, { owner: string; receipt: TransactionResult }>();
  private finishing = new Map<string, Promise<TransactionResult>>();
  private closeLeases = new Map<string, { expiresAt: number }>();
  constructor(
    private readonly makeId: () => string,
    private readonly now = Date.now,
  ) {}

  read(): LiveDrawing | null {
    if (this.value && !this.value.strokes.length && this.value.expiresAt <= this.now())
      this.value = null;
    if (!this.value) return null;
    const { owner: _, ...visible } = this.value;
    return visible;
  }

  private pruneCloseLeases(): void {
    for (const [id, lease] of this.closeLeases)
      if (lease.expiresAt <= this.now()) this.closeLeases.delete(id);
  }

  async prepareClose(leaseId: string): Promise<{ expiresAt: number }> {
    this.pruneCloseLeases();
    if (!this.closeLeases.has(leaseId) && this.closeLeases.size >= 16)
      return bad('Too many pending close attempts.');
    const lease = { expiresAt: this.now() + 120_000 };
    this.closeLeases.set(leaseId, lease);
    try {
      await Promise.allSettled([...this.finishing.values()]);
      if (this.closeLeases.get(leaseId) !== lease)
        return bad('The close attempt was cancelled. Try again.');
      if (this.read()?.strokes.length)
        return bad('Save, export, or explicitly discard the retained live drawing before closing.');
      if (lease.expiresAt <= this.now())
        return bad('The close attempt expired. Try closing again.');
      return lease;
    } catch (error) {
      if (this.closeLeases.get(leaseId) === lease) this.closeLeases.delete(leaseId);
      throw error;
    }
  }

  resumeClose(leaseId: string): void {
    this.closeLeases.delete(leaseId);
  }

  receipt(owner: string, sessionId: string): TransactionResult | undefined {
    const saved = this.completed.get(sessionId);
    return saved?.owner === owner ? structuredClone(saved.receipt) : undefined;
  }

  acknowledge(owner: string, sessionId: string, receipt: TransactionResult): void {
    if (this.value?.owner !== owner || this.value.sessionId !== sessionId)
      bad('Live drawing session changed before acknowledgement.');
    this.completed.set(sessionId, { owner, receipt: structuredClone(receipt) });
    while (this.completed.size > 64) this.completed.delete(this.completed.keys().next().value!);
    this.value = null;
  }

  async finish(
    owner: string,
    sessionId: string,
    page: DrawingScope | null,
    commit: (drawing: LiveDrawing) => Promise<TransactionResult>,
  ): Promise<TransactionResult> {
    const saved = this.receipt(owner, sessionId);
    if (saved) return saved;
    const draft = this.write(owner, { action: 'finish', sessionId }, page);
    if (!draft) return bad('Live drawing session is missing.');
    const pending = this.finishing.get(sessionId);
    if (pending) return pending;
    const operation = Promise.resolve()
      .then(() => commit(draft))
      .then((receipt) => {
        this.acknowledge(owner, sessionId, receipt);
        return receipt;
      })
      .catch((error: unknown) => {
        if (this.value?.sessionId === sessionId) this.value.status = 'unresolved';
        throw error;
      })
      .finally(() => this.finishing.delete(sessionId));
    this.finishing.set(sessionId, operation);
    return operation;
  }

  receiptForEditor(sessionId: string): TransactionResult | undefined {
    const saved = this.completed.get(sessionId);
    return saved ? structuredClone(saved.receipt) : undefined;
  }

  finishForEditor(
    sessionId: string,
    page: DrawingScope | null,
    commit: (drawing: LiveDrawing) => Promise<TransactionResult>,
  ): Promise<TransactionResult> {
    const saved = this.receiptForEditor(sessionId);
    if (saved) return Promise.resolve(saved);
    if (
      this.value?.sessionId !== sessionId ||
      !['unresolved', 'finishing'].includes(this.value.status ?? '')
    )
      return Promise.reject(
        new PptdError('INVALID_REQUEST', 'No failed drawing save is available to retry.'),
      );
    return this.finish(this.value.owner, sessionId, page, commit);
  }

  stop(sessionId: string): boolean {
    if (this.read()?.sessionId !== sessionId || this.finishing.has(sessionId)) return false;
    this.value = null;
    return true;
  }

  write(owner: string, input: Write, page: DrawingScope | null): LiveDrawing | null {
    this.pruneCloseLeases();
    if (this.closeLeases.size && input.action !== 'cancel')
      return bad('The Project is closing. Retry after it resumes.');
    const current = this.read();
    if (input.action === 'start') {
      if (current) return bad('A live drawing is already in progress.');
      if (
        !page ||
        page.pageId !== input.scope.pageId ||
        page.pageRevision !== input.scope.pageRevision
      )
        throw new PptdError('REVISION_CONFLICT', 'Drawing target changed.');
      this.value = {
        ...input.scope,
        owner,
        sessionId: this.makeId(),
        strokes: [],
        status: 'drawing',
        expiresAt: this.now() + 120_000,
      };
      return this.read();
    }
    if (!current || this.value?.owner !== owner || current.sessionId !== input.sessionId)
      return bad('Live drawing session is missing or expired.');
    if (input.action === 'cancel') {
      if (this.finishing.has(input.sessionId))
        return bad('The drawing is being saved. Wait for its receipt first.');
      this.value = null;
      return null;
    }
    if (current.status === 'finishing' || current.status === 'unresolved') {
      if (input.action === 'finish') {
        this.value.status = 'finishing';
        return current;
      }
      return bad('The drawing is awaiting its save receipt. Retry finish before editing it.');
    }
    if (!page || page.pageId !== current.pageId || page.pageRevision !== current.pageRevision) {
      this.value = { ...current, owner, status: 'conflicted' };
      throw new PptdError(
        'REVISION_CONFLICT',
        'Drawing target changed. The strokes remain available for recovery.',
        {
          sessionId: current.sessionId,
          pageId: current.pageId,
        },
      );
    }
    if (input.action === 'finish') {
      if (!current.strokes.length) return bad('Draw at least one stroke first.');
      this.value = { ...current, owner, status: 'finishing' };
      return this.read();
    }
    if (input.action !== 'append') return bad('Invalid drawing action.');
    if (current.strokes.length >= 100) return bad('Live drawing reached 100 strokes.');
    this.value = {
      ...current,
      owner,
      strokes: [...current.strokes, input.stroke],
      expiresAt: this.now() + 120_000,
    };
    return this.read();
  }
}

export function liveStrokeElement(
  stroke: LiveStroke,
  size: [number, number],
  id: string,
): PptdElement | null {
  const [width, height] = size;
  const points =
    stroke.points.length === 2
      ? [
          stroke.points[0],
          [
            (stroke.points[0][0] + stroke.points[1][0]) / 2,
            (stroke.points[0][1] + stroke.points[1][1]) / 2,
          ] as DrawingPoint,
          stroke.points[1],
        ]
      : stroke.points;
  const sample = points.map(([x, y, pressure], i) => {
    const u = i / (points.length - 1);
    const natural = 0.16 + 0.68 * Math.sin(Math.PI * u) ** 0.75 + 0.04 * Math.sin(6 * Math.PI * u);
    return { x: x * width, y: y * height, pressure: pressure ?? natural };
  });
  const e = createInkElement(sample, size, id, {
    color: stroke.color,
    width: stroke.width * width,
    preset: 'pen',
  });
  return e && { ...e, inkAuthor: 'agent' };
}

export function liveDrawingElements(drawing: LiveDrawing, size: [number, number]): PptdElement[] {
  const lines = drawing.strokes
    .map((stroke, i) => liveStrokeElement(stroke, size, 'live-' + drawing.sessionId + '-' + i))
    .filter((e): e is PptdElement => !!e);
  if (!lines.length) return bad('No drawable ink was supplied.');
  const boxes = lines.map((e) => e.bounds!);
  const x = Math.min(...boxes.map((b) => b[0])),
    y = Math.min(...boxes.map((b) => b[1]));
  const w = Math.max(...boxes.map((b) => b[0] + b[2])) - x,
    h = Math.max(...boxes.map((b) => b[1] + b[3])) - y;
  return [
    ...lines,
    {
      elementId: 'live-' + drawing.sessionId,
      elementType: 'group',
      bounds: [x, y, w, h],
      children: lines.map((e) => e.elementId),
    },
  ];
}
