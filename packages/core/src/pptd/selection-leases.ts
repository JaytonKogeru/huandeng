import { PptdError } from './types';

export interface AgentSelection {
  pageId: string | null;
  elementIds: string[];
  clientId?: string;
  presentationId?: string;
  occurrenceId?: string;
  versionId?: string;
  readOnly?: boolean;
}
export type SelectionResult = AgentSelection & {
  status: 'selected' | 'none' | 'pending' | 'ambiguous';
  candidates?: string[];
};
interface Lease {
  clientId: string;
  sequence: number;
  foreground: boolean;
  expiresAt: number;
  selection: AgentSelection | null;
}
type Reservation = { key: string; sequence: number };

export class SelectionLeases {
  private leases = new Map<string, Lease>();
  private sequences = new Map<string, number>();
  constructor(private now: () => number = Date.now) {}

  reserve(owner: string, input: Record<string, unknown>): Reservation | undefined {
    this.prune();
    const clientId = input.clientId ?? 'legacy';
    const key = owner + ':' + clientId;
    const previous = this.leases.get(key);
    const watermark = this.sequences.get(key) ?? 0;
    const sequence = input.sequence ?? watermark + 1;
    const foreground = input.foreground ?? true;
    if (
      typeof clientId !== 'string' ||
      !clientId ||
      clientId.length > 200 ||
      typeof sequence !== 'number' ||
      !Number.isSafeInteger(sequence) ||
      sequence < 1 ||
      typeof foreground !== 'boolean'
    )
      throw new PptdError('INVALID_REQUEST', 'Invalid selection lease.');
    if (sequence <= watermark) return undefined;
    if (!this.sequences.has(key) && this.sequences.size >= 4096)
      throw new PptdError('INVALID_REQUEST', 'Too many selection clients in this writer session.');
    if (!previous && this.leases.size >= 256)
      throw new PptdError('INVALID_REQUEST', 'Too many active selection clients.');
    this.sequences.set(key, sequence);
    this.leases.set(key, {
      clientId,
      sequence,
      foreground,
      expiresAt: this.now() + 30_000,
      selection: null,
    });
    return { key, sequence };
  }

  commit(reservation: Reservation, selection: AgentSelection): boolean {
    this.prune();
    const lease = this.leases.get(reservation.key);
    if (!lease || lease.sequence !== reservation.sequence) return false;
    lease.selection = structuredClone(selection);
    return true;
  }

  read(): SelectionResult {
    this.prune();
    const active = [...this.leases.values()].filter((lease) => lease.foreground);
    const empty = { pageId: null, elementIds: [] };
    if (active.length > 1)
      return {
        ...empty,
        status: 'ambiguous',
        candidates: active.map((lease) => lease.clientId).sort(),
      };
    if (!active.length) return { ...empty, status: 'none' };
    if (!active[0].selection) return { ...empty, status: 'pending' };
    return { ...structuredClone(active[0].selection), status: 'selected' };
  }

  private prune(): void {
    for (const [key, lease] of this.leases)
      if (lease.expiresAt <= this.now()) this.leases.delete(key);
  }
}
