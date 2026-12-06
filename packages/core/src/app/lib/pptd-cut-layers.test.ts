import { describe, expect, it } from 'vitest';
import type { CutGroup, CutLayer } from '../../pptd/cut-sheet';
import { cutLayerEdit } from './pptd-cut-layers';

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
