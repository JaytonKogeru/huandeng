import { expect, it } from 'vitest';
import { createPairing } from './companion-pairing.ts';

const first = { deckId: 'd', pageId: 'p', pageRevision: 'r1', renderRevision: 'render1' };
it('expires unswapped invites and swapped sessions by the server clock', () => {
  let now = 100;
  const p = createPairing({ now: () => now, codeMs: 10, sessionMs: 20 });
  const firstCode = p.issue(first).code;
  now = 110;
  expect(p.exchange(firstCode, first)).toBeNull();
  const secondCode = p.issue(first).code;
  const got = p.exchange(secondCode, first)!;
  expect(got.expiresAt).toBe(130);
  expect(p.active('Bearer ' + got.sessionToken)?.scope).toEqual(first);
  now = 130;
  expect(p.active('Bearer ' + got.sessionToken)).toBeNull();
  expect(p.activeCount()).toBe(0);
});
it('burns an invite once, rotates previous invitations, and retires only its selected active session', () => {
  const p = createPairing({ now: () => 100 });
  const old = p.issue(first).code;
  const next = p.issue(first).code;
  expect(p.exchange(old, first)).toBeNull();
  expect(p.exchange(next, { ...first, pageId: 'sibling' })).toBeNull();
  expect(p.exchange(next, { ...first, pageRevision: 'r2' })).toBeNull();
  const a = p.exchange(next, first)!;
  expect(p.exchange(next, first)).toBeNull();
  const b = p.exchange(p.issue(first).code, first)!;
  p.revoke(p.active('Bearer ' + a.sessionToken)!.id);
  expect(p.active('Bearer ' + a.sessionToken)).toBeNull();
  expect(p.active('Bearer ' + b.sessionToken)).not.toBeNull();
  const pending = p.issue(first).code;
  p.revoke();
  expect(p.active('Bearer ' + b.sessionToken)).toBeNull();
  expect(p.exchange(pending, first)).toBeNull();
});
