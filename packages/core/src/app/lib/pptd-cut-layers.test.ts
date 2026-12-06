import { describe, expect, it } from 'vitest';
import { type CutGroup, type CutLayer, validateCutSheet } from '../../pptd/cut-sheet';
import { cutLayerEdit, patchCutLayer } from './pptd-cut-layers';

const layer: CutLayer = {
  id: 'mark',
  element: { elementId: 'mark', elementType: 'shape', bounds: [0.42, 0.3, 0.1, 0.1] },
};
const base: CutGroup = {
  id: 'group',
  title: 'Track',
  scope: { kind: 'all' },
  layers: [layer],
};
const positions = new Map([
  ['first', 0],
  ['middle', 1],
  ['last', 2],
]);
const spans: NonNullable<CutGroup['spans']> = [
  { id: 'position', from: 'middle', to: 'first', layers: { mark: { bounds: { x: 0.62 } } } },
  { id: 'size', from: 'first', to: 'middle', layers: { mark: { bounds: { width: 0.2 } } } },
];

describe('Cut Desk geometry editing scope', () => {
  it('normalizes legacy empty spans without weakening validation or mutating evidence', () => {
    const empty = { id: 'empty', from: 'first', to: 'last', layers: {} };
    const original = {
      schemaVersion: 1,
      sequenceId: null,
      groups: [{ ...base, spans: [...spans, empty] }],
    };
    const normalized = validateCutSheet(original);
    expect(normalized.groups[0].spans).toEqual(spans);
    expect(original.groups[0].spans).toHaveLength(3);
    expect(() =>
      validateCutSheet({
        ...original,
        groups: [{ ...base, spans: [{ ...empty, from: undefined }] }],
      }),
    ).toThrow();
  });
  it('commits the chosen span with the first style and keeps its identity on later edits', () => {
    const target = { id: 'chosen', from: 'first', to: 'last' };
    const first = patchCutLayer(
      base,
      layer.id,
      'span',
      'middle',
      positions,
      { bounds: { x: 0.7 } },
      target,
    );
    expect(first.spans).toEqual([{ ...target, layers: { mark: { bounds: { x: 0.7 } } } }]);
    expect(
      ['first', 'middle', 'last'].map(
        (id) => cutLayerEdit(first, layer, 'span', id, positions).effective.bounds[0],
      ),
    ).toEqual([0.7, 0.7, 0.7]);
    const second = patchCutLayer(
      first,
      layer.id,
      'span',
      'middle',
      positions,
      { bounds: { y: 0.6 } },
      target,
    );
    expect(second.spans).toHaveLength(1);
    expect(second.spans?.[0].layers.mark.bounds).toEqual({ x: 0.7, y: 0.6 });
  });

  it('removes legacy empty spans when saving without hiding or resetting a real override', () => {
    const group = {
      ...base,
      spans: [
        ...spans,
        ...Array.from({ length: 98 }, (_, i) => ({
          id: `empty-${i}`,
          from: 'first',
          to: 'last',
          layers: {},
        })),
      ],
    };
    const next = patchCutLayer(group, layer.id, 'span', 'middle', positions, {
      bounds: { height: 0.3 },
    });
    expect(next.spans).toHaveLength(2);
    expect(next.spans?.[1].id).toBe('size');
    expect(cutLayerEdit(next, layer, 'span', 'middle', positions).effective.bounds).toEqual([
      0.62, 0.3, 0.2, 0.3,
    ]);
  });

  it('does not let an empty span hide an earlier real override', () => {
    const group = {
      ...base,
      spans: [...spans, { id: 'empty', from: 'first', to: 'middle', layers: {} }],
    };
    const edit = cutLayerEdit(group, layer, 'span', 'middle', positions);
    expect(edit.span?.id).toBe('size');
    expect(edit.canReset).toBe(true);
  });
  it('preserves Shared position and reports an active span position even if a later span only resizes', () => {
    const group = { ...base, spans };
    const shared = cutLayerEdit(group, layer, 'shared', 'middle', positions);
    expect(shared.effective.bounds).toEqual([0.42, 0.3, 0.1, 0.1]);
    expect(shared.positionOverride).toBe('span');
    const span = cutLayerEdit(group, layer, 'span', 'middle', positions);
    expect(span.effective.bounds).toEqual([0.62, 0.3, 0.2, 0.1]);
    expect(span.positionOverride).toBeUndefined();
    expect(span.span?.id).toBe('size');
    expect(
      cutLayerEdit(group, layer, 'shared', 'last', positions).positionOverride,
    ).toBeUndefined();
  });

  it('only blocks a lower-scope move for a real position override, not a resize or color', () => {
    const group: CutGroup = {
      ...base,
      spans,
      overrides: [
        { occurrenceId: 'middle', layers: { mark: { bounds: { x: 0.62 } } } },
        {
          occurrenceId: 'last',
          layers: { mark: { bounds: { height: 0.2 }, properties: { color: '#397bb7' } } },
        },
      ],
    };
    expect(cutLayerEdit(group, layer, 'shared', 'middle', positions).positionOverride).toBe('page');
    expect(cutLayerEdit(group, layer, 'span', 'middle', positions).positionOverride).toBe('page');
    expect(
      cutLayerEdit(group, layer, 'page', 'middle', positions).positionOverride,
    ).toBeUndefined();
    expect(
      cutLayerEdit(group, layer, 'shared', 'last', positions).positionOverride,
    ).toBeUndefined();
  });
});
