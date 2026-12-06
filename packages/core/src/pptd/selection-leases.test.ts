import { describe, expect, it } from 'vitest';
import { SelectionLeases } from './selection-leases';

describe('foreground selection leases', () => {
  it('ignores a delayed pinned selection after a newer request', () => {
    const leases = new SelectionLeases();
    const first = leases.reserve('ui', { clientId: 'editor', sequence: 1, foreground: true })!;
    const next = leases.reserve('ui', { clientId: 'editor', sequence: 2, foreground: true })!;
    leases.commit(next, { pageId: 'new', elementIds: [] });
    expect(leases.commit(first, { pageId: 'old-pin', elementIds: [] })).toBe(false);
    expect(leases.read()).toMatchObject({ status: 'selected', pageId: 'new' });
    expect(
      leases.reserve('ui', { clientId: 'editor', sequence: 1, foreground: true }),
    ).toBeUndefined();
  });
  it('returns explicit ambiguity, honors blur, and expires a disconnected renderer', () => {
    let now = 0;
    const leases = new SelectionLeases(() => now);
    for (const clientId of ['a', 'b']) {
      const lease = leases.reserve('ui-' + clientId, { clientId, sequence: 1, foreground: true })!;
      leases.commit(lease, { clientId, pageId: clientId, elementIds: [] });
    }
    expect(leases.read()).toMatchObject({
      status: 'ambiguous',
      pageId: null,
      candidates: ['a', 'b'],
    });
    leases.reserve('ui-b', { clientId: 'b', sequence: 2, foreground: false });
    expect(leases.read()).toMatchObject({ status: 'selected', pageId: 'a' });
    now = 30_000;
    expect(leases.read()).toMatchObject({ status: 'none', pageId: null });
  });
  it('never promotes another renderer while the only foreground target is still validating', () => {
    const leases = new SelectionLeases();
    leases.reserve('ui', { clientId: 'editor', sequence: 1, foreground: true });
    expect(leases.read()).toMatchObject({ status: 'pending', pageId: null });
  });
});

it('retains sequence watermarks after expiry without keeping foreground selection alive', () => {
  let now = 0;
  const leases = new SelectionLeases(() => now);
  const recent = leases.reserve('ui', { clientId: 'editor', sequence: 12 })!;
  leases.commit(recent, { pageId: 'new', elementIds: [] });
  now = 30_001;
  expect(leases.read().status).toBe('none');
  expect(leases.reserve('ui', { clientId: 'editor', sequence: 11 })).toBeUndefined();
  const next = leases.reserve('ui', { clientId: 'editor' })!;
  expect(next.sequence).toBe(13);
  expect(leases.commit(recent, { pageId: 'stale', elementIds: [] })).toBe(false);
  expect(leases.commit(next, { pageId: 'fresh', elementIds: [] })).toBe(true);
  expect(leases.read()).toMatchObject({ status: 'selected', pageId: 'fresh' });
});
