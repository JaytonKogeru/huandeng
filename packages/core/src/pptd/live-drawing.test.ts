import { describe, expect, it, vi } from 'vitest';
import {
  LiveDrawingSession,
  liveDrawingElements,
  liveStrokeElement,
  readLiveDrawingWrite,
} from './live-drawing';
import type { TransactionResult } from './types';

const id = '41ea5f44-f39b-472e-9ece-48f8793a67a0';
const scope = { pageId: 'page', pageRevision: 'sha256:' + 'a'.repeat(64) };
const start = readLiveDrawingWrite({ action: 'start', ...scope });
const append = readLiveDrawingWrite({
  action: 'append',
  sessionId: id,
  stroke: {
    color: '#147a7c',
    width: 0.003,
    points: [
      [0.2, 0.2],
      [0.4, 0.5],
    ],
  },
});
const finish = readLiveDrawingWrite({ action: 'finish', sessionId: id });
describe('live drawing transient session', () => {
  it('streams only after an append and then yields one editable group', () => {
    const session = new LiveDrawingSession(
      () => id,
      () => 0,
    );
    expect(session.write('agent', start, scope)?.strokes).toHaveLength(0);
    expect(() => session.write('other', append, scope)).toThrow();
    expect(session.write('agent', append, scope)?.strokes).toHaveLength(1);
    const complete = session.write('agent', finish, scope)!;
    expect(session.read()?.status).toBe('finishing');
    session.acknowledge('agent', id, { operationId: 'saved' } as TransactionResult);
    expect(session.read()).toBeNull();
    const strokes = liveDrawingElements(complete, [960, 540]);
    expect(strokes[1]).toMatchObject({ elementType: 'group', children: [strokes[0].elementId] });
    expect(strokes[0]).toMatchObject({ elementType: 'line', inkStroke: true, inkAuthor: 'agent' });
  });
  it('stops, expires and rejects stale revisions', () => {
    let now = 0;
    const s = new LiveDrawingSession(
      () => id,
      () => now,
    );
    s.write('agent', start, scope);
    expect(s.stop('other')).toBe(false);
    expect(s.stop(id)).toBe(true);
    expect(() => s.write('agent', append, scope)).toThrow();
    s.write('agent', start, scope);
    now = 120_000;
    expect(s.read()).toBeNull();
    s.write('agent', start, scope);
    expect(() => s.write('agent', append, { ...scope, pageRevision: 'different' })).toThrow();
    expect(s.read()?.status).toBe('conflicted');
  });
  it('retains conflicted strokes and permits explicit recovery or discard', () => {
    let now = 0;
    const session = new LiveDrawingSession(
      () => id,
      () => now,
    );
    session.write('agent', start, scope);
    session.write('agent', append, scope);
    expect(() => session.write('agent', finish, { ...scope, pageRevision: 'changed' })).toThrow(
      'remain available',
    );
    now = 300_000;
    expect(session.read()).toMatchObject({ status: 'conflicted', strokes: [expect.any(Object)] });
    expect(session.stop(id)).toBe(true);
  });
  it('retains the exact finishing draft after IO failure and replays the durable receipt once', async () => {
    const session = new LiveDrawingSession(() => id);
    session.write('agent', start, scope);
    session.write('agent', append, scope);
    const saved = { operationId: 'durable' } as TransactionResult;
    const commit = vi.fn().mockRejectedValueOnce(new Error('EIO')).mockResolvedValue(saved);
    await expect(session.finish('agent', id, scope, commit)).rejects.toThrow('EIO');
    const retained = session.read();
    expect(retained?.strokes).toHaveLength(1);
    expect(() => session.write('agent', append, scope)).toThrow('Retry finish');
    expect(await session.finish('agent', id, { ...scope, pageRevision: 'newer' }, commit)).toEqual(
      saved,
    );
    expect(commit.mock.calls[1][0]).toEqual(retained);
    expect(session.read()).toBeNull();
    expect(await session.finish('agent', id, null, commit)).toEqual(saved);
    expect(commit).toHaveBeenCalledTimes(2);
  });
  it('shares concurrent finish and prevents cancel while the writer is saving', async () => {
    const session = new LiveDrawingSession(() => id);
    session.write('agent', start, scope);
    session.write('agent', append, scope);
    let resolve!: (receipt: TransactionResult) => void;
    const commit = vi.fn(
      () =>
        new Promise<TransactionResult>((done) => {
          resolve = done;
        }),
    );
    const first = session.finish('agent', id, scope, commit);
    const second = session.finish('agent', id, scope, commit);
    expect(session.stop(id)).toBe(false);
    await Promise.resolve();
    resolve({ operationId: 'one' } as TransactionResult);
    await expect(Promise.all([first, second])).resolves.toEqual([
      { operationId: 'one' },
      { operationId: 'one' },
    ]);
    expect(commit).toHaveBeenCalledTimes(1);
  });
  it('uses tapered Agent ink by default and preserves explicit pressure', () => {
    const stroke = {
      color: '#147a7c',
      width: 0.006,
      points: [
        [0.2, 0.4],
        [0.35, 0.35],
        [0.6, 0.42],
      ] as [number, number][],
    };
    const tapered = liveStrokeElement(stroke, [960, 540], 'a')!;
    const explicit = liveStrokeElement(
      { ...stroke, points: stroke.points.map(([x, y]) => [x, y, 1] as [number, number, number]) },
      [960, 540],
      'a',
    )!;
    expect(tapered.inkOutline).toBeTruthy();
    expect(tapered.inkOutline).not.toEqual(explicit.inkOutline);
    expect(tapered.inkAuthor).toBe('agent');
  });
  it('rejects invalid colors, coordinates and stroke sizes', () => {
    for (const stroke of [
      {
        color: 'url(page)',
        width: 0.002,
        points: [
          [0, 0],
          [1, 1],
        ],
      },
      {
        color: '#ababab',
        width: 20,
        points: [
          [0, 0],
          [1, 1],
        ],
      },
      {
        color: '#ababab',
        width: 0.002,
        points: [
          [0, 0],
          [2, 1],
        ],
      },
    ])
      expect(() => readLiveDrawingWrite({ action: 'append', sessionId: id, stroke })).toThrow();
  });
});

describe('live drawing close fence', () => {
  it('exposes a failed commit as unresolved and permits explicit stop', async () => {
    const session = new LiveDrawingSession(() => id);
    session.write('agent', start, scope);
    session.write('agent', append, scope);
    await expect(
      session.finish('agent', id, scope, async () => {
        throw new Error('EIO');
      }),
    ).rejects.toThrow('EIO');
    expect(session.read()?.status).toBe('unresolved');
    expect(session.stop(id)).toBe(true);
  });

  it('vetoes retained ink and releases its own fence on failure', async () => {
    const session = new LiveDrawingSession(() => id);
    session.write('agent', start, scope);
    session.write('agent', append, scope);
    await expect(session.prepareClose('close-A')).rejects.toThrow('drawing');
    expect(session.write('agent', append, scope)?.strokes).toHaveLength(2);
  });

  it('fences late agent strokes and resumes only its matching close attempt', async () => {
    const session = new LiveDrawingSession(() => id);
    session.write('agent', start, scope);
    await session.prepareClose('close-A');
    session.resumeClose('close-B');
    expect(() => session.write('agent', append, scope)).toThrow('closing');
    session.resumeClose('close-A');
    expect(session.write('agent', append, scope)?.strokes).toHaveLength(1);
  });

  it('drains an in-flight durable finish before acknowledging a close fence', async () => {
    const session = new LiveDrawingSession(() => id);
    session.write('agent', start, scope);
    session.write('agent', append, scope);
    let resolve!: (receipt: TransactionResult) => void;
    const finishPromise = session.finish(
      'agent',
      id,
      scope,
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await Promise.resolve();
    let acknowledged = false;
    const closing = session.prepareClose('close-A').then(() => {
      acknowledged = true;
    });
    await Promise.resolve();
    expect(acknowledged).toBe(false);
    resolve({ operationId: 'saved' } as TransactionResult);
    await Promise.all([finishPromise, closing]);
    expect(session.read()).toBeNull();
    expect(() => session.write('agent', start, scope)).toThrow('closing');
  });
});

it('does not acknowledge a cancelled close lease after a slow finish finally completes', async () => {
  const session = new LiveDrawingSession(() => id);
  session.write('agent', start, scope);
  session.write('agent', append, scope);
  let resolve!: (receipt: TransactionResult) => void;
  const saving = session.finish(
    'agent',
    id,
    scope,
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  await Promise.resolve();
  const closing = session.prepareClose('close-cancelled');
  session.resumeClose('close-cancelled');
  const rejected = expect(closing).rejects.toThrow('cancelled');
  resolve({ operationId: 'saved' } as TransactionResult);
  await Promise.all([saving, rejected]);
});
