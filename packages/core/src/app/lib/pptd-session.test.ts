import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ResourceRequest, ResourceTicket } from '../../pptd/session-authority';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetModules();
});

function capability(expiresAt = 3_600_000) {
  return { token: 'test-token', role: 'ui', epoch: 'test', expiresAt };
}

function ticket(request: ResourceRequest): ResourceTicket {
  return { ...request, ticket: JSON.stringify(request), expiresAt: Date.now() + 900_000 };
}

async function sessionFixture() {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  vi.resetModules();
  vi.stubGlobal('window', { __HUANDENG_EXPORT_AUTH__: capability() });
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
    const { resources } = JSON.parse(String(init.body)) as { resources: ResourceRequest[] };
    return { ok: true, json: async () => resources.map(ticket) };
  });
  vi.stubGlobal('fetch', fetcher);
  const session = await import('./pptd-session');
  return { session, fetcher };
}

describe('project session and resource lifetime', () => {
  it('stops renewal and SSE retries after cached authentication expires', async () => {
    const { session, fetcher } = await sessionFixture();
    vi.stubGlobal('window', { __HUANDENG_EXPORT_AUTH__: capability(100) });
    await session.prepareResources('/__pptd', { src: 'media/a.png' });
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(vi.getTimerCount()).toBe(0);
    const connection = vi.fn();
    const disconnect = session.subscribeAuthenticated('/__pptd', '/events', () => {}, connection);
    await vi.advanceTimersByTimeAsync(0);
    expect(connection).toHaveBeenCalledWith(false);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
    disconnect();
    session.stopProjectResources();
  });

  it('retries transient SSE failure but stops when the server rejects the session', async () => {
    const { session, fetcher } = await sessionFixture();
    fetcher.mockImplementationOnce(async () => {
      throw Error('offline');
    });
    fetcher.mockImplementationOnce(async () => ({ ok: false, status: 401, json: async () => [] }));
    const disconnect = session.subscribeAuthenticated(
      '/__pptd',
      '/events',
      () => {},
      () => {},
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    disconnect();
    session.stopProjectResources();
  });

  it('refills evicted pinned tickets once per render batch without changing their revision', async () => {
    const { session, fetcher } = await sessionFixture();
    await session.prepareResources('/__pptd', {
      assetRevisions: { 'media/pinned.png': 'sha256:pinned' },
    });
    await session.prepareResources(
      '/__pptd',
      Array.from({ length: 3000 }, (_, i) => ({ src: `media/${i}.png` })),
    );
    fetcher.mockClear();
    const url = '/__pptd/asset?path=media%2Fpinned.png';
    for (let index = 0; index < 100; index++) session.resourceUrl(url, 'sha256:pinned');
    await vi.waitFor(() => {
      const selected = new URL(
        session.resourceUrl(url, 'sha256:pinned'),
        'http://fixture',
      ).searchParams.get('ticket');
      expect(JSON.parse(selected ?? 'null')?.revision).toBe('sha256:pinned');
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const requested = JSON.parse(String(fetcher.mock.calls[0][1].body)) as {
      resources: ResourceRequest[];
    };
    expect(requested.resources).toEqual([
      { route: '/asset', path: 'media/pinned.png', revision: 'sha256:pinned' },
    ]);
    session.stopProjectResources();
  });

  it('blocks render-driven retries after authorization failure until prepare establishes a new attempt', async () => {
    const { session, fetcher } = await sessionFixture();
    session.startProjectResources('/__pptd');
    fetcher.mockResolvedValueOnce({ ok: false, json: async () => [] });
    const url = '/__pptd/asset?path=media%2Fmissing.png';
    for (let index = 0; index < 100; index++) session.resourceUrl(url);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(0);
    for (let index = 0; index < 100; index++) session.resourceUrl(url);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await session.prepareResources('/__pptd', {});
    session.resourceUrl(url);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    session.stopProjectResources();
  });

  it('bounds queued cache misses even when a render asks for 9000 different resources', async () => {
    const { session, fetcher } = await sessionFixture();
    session.startProjectResources('/__pptd');
    for (let index = 0; index < 9000; index++)
      session.resourceUrl(`/__pptd/asset?path=media%2Fqueued-${index}.png`);
    const count = () =>
      fetcher.mock.calls.reduce(
        (sum, [, init]) =>
          sum +
          (JSON.parse(String(init.body)) as { resources: ResourceRequest[] }).resources.length,
        0,
      );
    await vi.waitFor(() => expect(count()).toBe(8192));
    expect(
      fetcher.mock.calls.every(
        ([, init]) =>
          (JSON.parse(String(init.body)) as { resources: ResourceRequest[] }).resources.length <=
          900,
      ),
    ).toBe(true);
    session.stopProjectResources();
  });

  it('rejects an expired capability even when its promise is cached in a browser', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    vi.resetModules();
    const storage = new Map([['huandeng:session:http://fixture', JSON.stringify(capability(100))]]);
    vi.stubGlobal('window', {
      location: { origin: 'http://fixture', hash: '' },
      sessionStorage: {
        getItem: (key: string) => storage.get(key),
        removeItem: (key: string) => storage.delete(key),
      },
    });
    const { sessionHeaders } = await import('./pptd-session');
    expect(await sessionHeaders('/__pptd')).toEqual({ 'x-huandeng-token': 'test-token' });
    vi.setSystemTime(101);
    await expect(sessionHeaders('/__pptd')).rejects.toThrow('Reopen the Project');
    expect(storage.size).toBe(0);
  });

  it('bounds desktop renewal when IPC keeps returning an expired cached capability', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(100_000);
    vi.resetModules();
    const renew = vi.fn().mockResolvedValue(capability(1));
    vi.stubGlobal('window', { huandengDesktop: { session: renew } });
    const { sessionHeaders } = await import('./pptd-session');
    await expect(sessionHeaders('/__pptd')).rejects.toThrow('Reopen the Project');
    expect(renew).toHaveBeenCalledTimes(2);
  });

  it('invalidates delayed resource responses and timers when the document disconnects', async () => {
    const { session, fetcher } = await sessionFixture();
    let finish:
      | ((value: { ok: boolean; json: () => Promise<ResourceTicket[]> }) => void)
      | undefined;
    fetcher.mockImplementationOnce(
      async () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending = session.prepareResources('/__pptd', { src: 'media/retained.png' });
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const signal = fetcher.mock.calls[0][1].signal;
    session.stopProjectResources();
    finish?.({
      ok: true,
      json: async () => [ticket({ route: '/asset', path: 'media/retained.png' })],
    });
    await pending;
    expect(signal?.aborted).toBe(true);
    expect(session.resourceUrl('/__pptd/asset?path=media%2Fretained.png')).not.toContain('ticket=');
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(1_800_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('keeps an exact 8192-ticket bound and preserves selected and pinned revision identities', async () => {
    const { session, fetcher } = await sessionFixture();
    const value = Array.from({ length: 3000 }, (_, i) => ({ src: `media/${i}.png` }));
    await session.prepareResources('/__pptd', value);
    fetcher.mockClear();
    await session.refreshProjectResources('/__pptd');
    const renewed = fetcher.mock.calls.flatMap(
      ([, init]) => (JSON.parse(String(init.body)) as { resources: ResourceRequest[] }).resources,
    );
    expect(renewed).toHaveLength(8192);
    const path = 'media/shared.png';
    await session.prepareResources('/__pptd', { assetRevisions: { [path]: 'sha256:old' } });
    await session.prepareResources('/__pptd', { assetRevisions: { [path]: 'sha256:new' } });
    await session.refreshProjectResources('/__pptd');
    const url = `/__pptd/asset?path=${encodeURIComponent(path)}`;
    const selected = new URL(session.resourceUrl(url), 'http://fixture').searchParams.get('ticket');
    const pinned = new URL(
      session.resourceUrl(url, 'sha256:old'),
      'http://fixture',
    ).searchParams.get('ticket');
    expect(JSON.parse(selected ?? 'null').revision).toBe('sha256:new');
    expect(JSON.parse(pinned ?? 'null').revision).toBe('sha256:old');
    session.stopProjectResources();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not let an older authorization response replace the latest selected revision', async () => {
    const { session, fetcher } = await sessionFixture();
    let finish:
      | ((value: { ok: boolean; json: () => Promise<ResourceTicket[]> }) => void)
      | undefined;
    fetcher.mockImplementationOnce(
      async () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const old = session.prepareResources('/__pptd', {
      assetRevisions: { 'media/shared.png': 'sha256:old' },
    });
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    await session.prepareResources('/__pptd', {
      assetRevisions: { 'media/shared.png': 'sha256:new' },
    });
    const requests = (
      JSON.parse(String(fetcher.mock.calls[0][1].body)) as { resources: ResourceRequest[] }
    ).resources;
    finish?.({ ok: true, json: async () => requests.map(ticket) });
    await old;
    const selected = new URL(
      session.resourceUrl('/__pptd/asset?path=media%2Fshared.png'),
      'http://fixture',
    ).searchParams.get('ticket');
    expect(JSON.parse(selected ?? 'null').revision).toBe('sha256:new');
    session.stopProjectResources();
  });
});
