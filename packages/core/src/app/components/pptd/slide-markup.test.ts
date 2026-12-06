import { describe, expect, it } from 'vitest';
import { markIsCurrent, markupHandoff, selectPaintMarkup } from './slide-markup';

const scope = {
  deckId: 'deck',
  pageId: 'slide',
  pageRevision: 'sha256:page',
  renderRevision: 'sha256:render',
} as const;
const mark = {
  id: 'mark-a',
  points: [
    [0.25, 0.2],
    [0.28, 0.3],
    [0.24, 0.21],
  ] as [number, number][],
  note: 'Color this shape teal',
  elementId: 'target',
  pageRevision: scope.pageRevision,
  renderRevision: scope.renderRevision,
};

describe('drawn slide markup handoff', () => {
  it('binds the current mark to exact slide revisions without assuming authorization', () => {
    expect(markIsCurrent(mark, scope)).toBe(true);
    expect(markIsCurrent(mark, { ...scope, renderRevision: 'sha256:changed' })).toBe(false);
    const result = markupHandoff(mark, scope);
    expect(result).toContain('Color this shape teal');
    expect(result).toContain('"elementId": "target"');
    expect(result).toContain('normalized');
    expect(result).toContain('slide');
    expect(result).not.toMatch(/https?:|approvalNonce|x-huandeng-token/);
  });

  it('retains old point fields and emits all normalized grouped paths without joining them', () => {
    const second: [[number, number], [number, number]] = [
      [0.50291, 0.65731],
      [0.55812, 0.66452],
    ];
    const handoff = markupHandoff({ ...mark, strokes: [second] }, scope);
    const data = JSON.parse(handoff.slice(handoff.indexOf('{'), handoff.indexOf('}') + 1));
    expect(data.normalizedPoints).toEqual(mark.points);
    expect(data.normalizedPaths).toEqual([
      mark.points,
      [
        [0.5029, 0.6573],
        [0.5581, 0.6645],
      ],
    ]);
  });

  it('does not build action text from a stale mark', () => {
    expect(() => markupHandoff(mark, { ...scope, pageRevision: 'sha256:old' })).toThrow();
  });
});

it('continues only from a saved current mark, without unrelated current marks', () => {
  const another = { ...mark, id: 'another' };
  const stale = { ...mark, id: 'old', renderRevision: 'sha256:older' as const };
  const resolved = { ...mark, id: 'done', resolved: true };
  const marks = [another, stale, resolved, mark];
  expect(selectPaintMarkup(marks, scope, mark.id)).toEqual({ selected: mark, marks: [mark] });
  expect(selectPaintMarkup(marks, scope, stale.id)).toBeUndefined();
  expect(selectPaintMarkup(marks, scope, resolved.id)).toBeUndefined();
  expect(selectPaintMarkup(marks, scope, 'deleted')).toBeUndefined();
});
