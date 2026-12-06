import { afterEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  files: vi.fn(),
  read: vi.fn(),
  delay: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('node:fs/promises', () => ({
  default: { realpath: vi.fn(async (value: string) => value) },
}));
vi.mock('node:timers/promises', () => ({ setTimeout: mocks.delay }));
vi.mock('./project-entry.cjs', () => ({
  resolveProjectEntry: vi.fn(async (value: string) => value),
}));
vi.mock('./session-files.cjs', () => ({
  discoveryFiles: mocks.files,
  readDiscoveryRecord: mocks.read,
  loopbackOrigin: (url: string) => url,
  projectKey: (entry: string) => entry,
  runtimeRoot: vi.fn(),
}));

import { connectClient } from './client';

const record = (epoch: string) => ({
  entry: 'deck.pptd',
  url: 'http://127.0.0.1:4444',
  pid: 42,
  epoch,
  protocol: 2,
  agentToken: 'a'.repeat(43),
  launcherToken: 'b'.repeat(43),
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
it('continues discovery until a replacement authenticated writer appears', async () => {
  mocks.files.mockResolvedValue(['record']);
  mocks.read.mockResolvedValueOnce(record('stale')).mockResolvedValue(record('fresh'));
  const fetch = vi
    .fn()
    .mockResolvedValueOnce({ ok: false, json: async () => ({ message: 'expired token' }) })
    .mockResolvedValue({
      ok: true,
      json: async () => ({
        entry: 'deck.pptd',
        epoch: 'fresh',
        deckId: 'deck',
        writable: true,
        sessionToken: 'new',
      }),
    });
  vi.stubGlobal('fetch', fetch);
  expect((await connectClient({ entry: 'deck.pptd' })).url).toBe('http://127.0.0.1:4444');
  expect(fetch).toHaveBeenCalledTimes(2);
});
it('does not repeatedly authenticate the same rejected record while waiting for replacement', async () => {
  mocks.files.mockResolvedValue(['record']);
  mocks.read.mockResolvedValue(record('stale'));
  const fetch = vi
    .fn()
    .mockResolvedValue({ ok: false, json: async () => ({ message: 'expired token' }) });
  vi.stubGlobal('fetch', fetch);
  await expect(connectClient({ entry: 'deck.pptd' })).rejects.toThrow(
    'No authenticated local session',
  );
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(mocks.files).toHaveBeenCalledTimes(40);
});

it('retries a transient transport failure for the same writer identity', async () => {
  mocks.files.mockResolvedValue(['record']);
  mocks.read.mockResolvedValue(record('fresh'));
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('fetch failed'))
    .mockResolvedValue({
      ok: true,
      json: async () => ({
        entry: 'deck.pptd',
        epoch: 'fresh',
        deckId: 'deck',
        writable: true,
        sessionToken: 'new',
      }),
    });
  vi.stubGlobal('fetch', fetch);
  expect((await connectClient({ entry: 'deck.pptd' })).url).toBe('http://127.0.0.1:4444');
  expect(fetch).toHaveBeenCalledTimes(2);
});
