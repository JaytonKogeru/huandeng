import { describe, expect, it } from 'vitest';
import {
  LiveDrawingSession,
  liveDrawingElements,
  liveStrokeElement,
  readLiveDrawingWrite,
} from './live-drawing';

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
    expect(s.read()).toBeNull();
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
