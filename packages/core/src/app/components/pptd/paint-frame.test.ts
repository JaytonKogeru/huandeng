import { describe, expect, it } from 'vitest';
import { paintCanvasSize, paintFrameMessage } from './paint-frame';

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
      send({ type: 'huandeng-paint:save', png: new ArrayBuffer(1), psd: new ArrayBuffer(1) })?.type,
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
