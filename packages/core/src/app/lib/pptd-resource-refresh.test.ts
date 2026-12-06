import { describe, expect, it, vi } from 'vitest';
import { SessionAuthority } from '../../pptd/session-authority';
import { isRefreshViewShortcut } from './pptd-keyboard';
import {
  invalidateResourceUrls,
  resourceRefreshRevision,
  resourceRenewalDelay,
  subscribeResourceRefresh,
} from './pptd-resource-refresh';
import { resourceUrl } from './pptd-session';

describe('project resource recovery', () => {
  it('renews an expiring desktop UI session without restarting the Editor', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    vi.resetModules();
    const session = vi
      .fn()
      .mockResolvedValueOnce({
        token: 'first-test-token',
        epoch: 'test',
        expiresAt: 720_000,
        role: 'ui',
      })
      .mockResolvedValueOnce({
        token: 'renewed-test-token',
        epoch: 'test',
        expiresAt: 1_440_000,
        role: 'ui',
      });
    vi.stubGlobal('window', { huandengDesktop: { session } });
    try {
      const { sessionHeaders } = await import('./pptd-session');
      expect(await sessionHeaders('/__pptd')).toEqual({ 'x-huandeng-token': 'first-test-token' });
      vi.setSystemTime(660_000);
      const [first, second] = await Promise.all([
        sessionHeaders('/__pptd'),
        sessionHeaders('/__pptd'),
      ]);
      expect(first).toEqual({ 'x-huandeng-token': 'renewed-test-token' });
      expect(second).toEqual(first);
      expect(session).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
  it('renews cached tickets before they expire over a long editor session', () => {
    let now = 0;
    const authority = new SessionAuthority('fixture', () => now);
    const capability = authority.createUiCapability();
    const request = {
      route: '/asset',
      path: 'media/test.png',
      revision: `sha256:${'a'.repeat(64)}`,
    };
    let ticket = authority.issueResource(request, capability);
    const first = ticket.ticket;
    now += resourceRenewalDelay([ticket.expiresAt], now);
    ticket = authority.issueResource(request, capability);
    expect(now).toBe(10 * 60 * 1000);
    expect(ticket.ticket).toBe(first);
    now += resourceRenewalDelay([ticket.expiresAt], now);
    ticket = authority.issueResource(request, capability);
    expect(now).toBe(14 * 60 * 1000);
    expect(ticket.ticket).not.toBe(first);
    for (let step = 0; step < 80; step++) {
      const next = now + resourceRenewalDelay([ticket.expiresAt], now);
      expect(next).toBeLessThan(ticket.expiresAt);
      now = next;
      ticket = authority.issueResource(request, capability);
      expect(
        authority.authorizeResource(
          '/asset',
          new URLSearchParams({
            path: request.path,
            revision: request.revision,
            ticket: ticket.ticket,
          }),
          'GET',
        ),
      ).toBe(true);
    }
  });

  it('changes image request identity without changing document revisions or external URLs', () => {
    const url = `/__pptd/asset?path=media%2Ftest.png&revision=sha256%3A${'a'.repeat(64)}`;
    const before = resourceUrl(url);
    const seen: number[] = [];
    const unsubscribe = subscribeResourceRefresh(() => seen.push(resourceRefreshRevision()));
    invalidateResourceUrls();
    const after = new URL(resourceUrl(url), 'http://127.0.0.1');
    expect(after.searchParams.get('refresh')).toBe(String(resourceRefreshRevision()));
    expect(after.searchParams.get('revision')).toBe(`sha256:${'a'.repeat(64)}`);
    expect(after.pathname).toBe('/__pptd/asset');
    expect(resourceUrl(url)).not.toBe(before);
    expect(resourceUrl('https://example.test/image.png')).toBe('https://example.test/image.png');
    expect(resourceUrl('/__pptd/exports/demo/download')).toBe('/__pptd/exports/demo/download');
    expect(seen).toHaveLength(1);
    unsubscribe();
    invalidateResourceUrls();
    expect(seen).toHaveLength(1);
  });

  it('recognizes refresh without taking the rectangle tool or modified commands', () => {
    const key = { key: 'r', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
    expect(isRefreshViewShortcut(key)).toBe(false);
    expect(isRefreshViewShortcut({ ...key, ctrlKey: true })).toBe(true);
    expect(isRefreshViewShortcut({ ...key, key: 'R', metaKey: true })).toBe(true);
    expect(isRefreshViewShortcut({ ...key, ctrlKey: true, altKey: true })).toBe(false);
    expect(isRefreshViewShortcut({ ...key, ctrlKey: true, shiftKey: true })).toBe(false);
  });
});
