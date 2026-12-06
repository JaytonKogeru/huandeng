import { describe, expect, it } from 'vitest';
import { PptdClientError } from '@/lib/pptd-backend';
import { paintCanvasSize, paintFrameMessage, paintSaveWasRejected } from './paint-frame';

describe('Klecks paint frame bridge', () => {
  it('fits the page to the upstream limit without cropping or changing normal sizes', () => {
    expect(paintCanvasSize([960, 540])).toEqual([960, 540]);
    expect(paintCanvasSize([4096, 2304])).toEqual([2048, 1152]);
    expect(paintCanvasSize([150, 3000])).toEqual([102, 2048]);
  });

  it('checks both the origin and the current frame before handling a message', () => {
    const frame = {} as Window;
    const ready = { type: 'huandeng-paint:ready' };
    expect(
      paintFrameMessage(
        { source: {} as Window, origin: 'http://localhost', data: ready },
        frame,
        'http://localhost',
      ),
    ).toBeNull();
    expect(
      paintFrameMessage(
        { source: frame, origin: 'https://example.com', data: ready },
        frame,
        'http://localhost',
      ),
    ).toBeNull();
    expect(
      paintFrameMessage(
        { source: frame, origin: 'http://localhost', data: ready },
        frame,
        'http://localhost',
      ),
    ).toEqual(ready);
  });

  it('validates a native frame dirty state and never accepts a string value', () => {
    const frame = {} as Window;
    const send = (dirty: unknown) =>
      paintFrameMessage(
        {
          source: frame,
          origin: 'http://localhost',
          data: { type: 'huandeng-paint:dirty', dirty },
        },
        frame,
        'http://localhost',
      );
    expect(send(false)).toEqual({ type: 'huandeng-paint:dirty', dirty: false });
    expect(send(true)).toEqual({ type: 'huandeng-paint:dirty', dirty: true });
    expect(send('false')).toBeNull();
  });

  it('only accepts a genuine nonempty binary png/psd payload', () => {
    const frame = {} as Window;
    const send = (data: unknown) =>
      paintFrameMessage(
        { source: frame, origin: 'http://localhost', data },
        frame,
        'http://localhost',
      );
    expect(
      send({ type: 'huandeng-paint:save', png: 'or a URL', psd: new ArrayBuffer(1) }),
    ).toBeNull();
    expect(
      send({ type: 'huandeng-paint:save', png: new ArrayBuffer(0), psd: new ArrayBuffer(1) }),
    ).toBeNull();
    expect(
      send({
        type: 'huandeng-paint:save',
        id: '00000000-0000-4000-8000-000000000001',
        png: new ArrayBuffer(1),
        psd: new ArrayBuffer(1),
      })?.type,
    ).toBe('huandeng-paint:save');
  });
});

it('requires correlated recovery validation from the exact paint frame', () => {
  const frame = {} as Window;
  const origin = 'http://localhost';
  const data = { type: 'huandeng-paint:recovery-validated', id: 7 };
  expect(paintFrameMessage({ source: frame, origin, data }, frame, origin)).toMatchObject(data);
  expect(
    paintFrameMessage({ source: frame, origin, data: { ...data, id: '7' } }, frame, origin),
  ).toBeNull();
  expect(paintFrameMessage({ source: {} as Window, origin, data }, frame, origin)).toBeNull();
});

it('only releases known rejected writes and keeps uncertain earlier results pinned', () => {
  expect(paintSaveWasRejected(new PptdClientError('REVISION_CONFLICT', 'Changed', 409))).toBe(true);
  expect(paintSaveWasRejected(new PptdClientError('INVALID_REQUEST', 'Invalid', 400))).toBe(true);
  expect(paintSaveWasRejected(new PptdClientError('READ_ONLY', 'Read-only', 403))).toBe(true);
  for (const error of [
    new Error('Lost response'),
    new PptdClientError('NETWORK_ERROR', 'Offline'),
    new PptdClientError('REVISION_CONFLICT', 'Gateway', 503),
    new PptdClientError('PENDING_RECOVERY', 'Incomplete write', 409),
    new PptdClientError('RECOVERY_REQUIRED', 'Unknown write', 409),
    new PptdClientError('SAVE_FAILED', 'Write failed', 400),
    new PptdClientError('UNRECOGNIZED', 'Unknown response', 400),
  ])
    expect(paintSaveWasRejected(error)).toBe(false);
  expect(paintSaveWasRejected(new PptdClientError('REVISION_CONFLICT', 'Changed', 409), true)).toBe(
    false,
  );
});

it('accepts only correlated PSD snapshot data or a correlated error from the current frame', () => {
  const frame = {} as Window;
  const origin = 'http://localhost';
  const psd = new ArrayBuffer(12);
  const data = { type: 'huandeng-paint:snapshot-result', id: 3, psd };
  const parse = (data: unknown) =>
    paintFrameMessage({ source: frame, origin, data }, frame, origin);
  expect(parse(data)).toEqual(data);
  expect(parse({ ...data, id: '3' })).toBeNull();
  expect(parse({ ...data, psd: new ArrayBuffer(0) })).toBeNull();
  expect(parse({ ...data, error: 'Both data and error' })).toBeNull();
  expect(parse({ type: data.type, id: 3, error: 'Failed snapshot' })).toMatchObject({
    error: 'Failed snapshot',
  });
  expect(paintFrameMessage({ source: {} as Window, origin, data }, frame, origin)).toBeNull();
});
