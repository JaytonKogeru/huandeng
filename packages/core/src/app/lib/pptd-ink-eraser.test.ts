import { describe, expect, it } from 'vitest';
import { deckFixture } from '../../pptd/fixtures.test-utils';
import type { PptdElement } from '../../pptd/types';
import { canEraseCanvasInk, isInkEraseClick } from './pptd-ink-eraser';

const stroke: PptdElement = { elementId: 'ink', elementType: 'line', inkStroke: true };
const page = (extras: PptdElement[] = [], fields: Partial<PptdElement> = {}) =>
  deckFixture([{ ...stroke, ...fields }, ...extras]).pages[0];

describe('Canvas object ink eraser', () => {
  it('admits only native active, visible and unlocked ink', () => {
    expect(canEraseCanvasInk(page(), 'ink')).toBe(true);
    expect(canEraseCanvasInk(page(), 'blank')).toBe(false);
    for (const fields of [
      { elementType: 'text' },
      { elementType: 'image' },
      { inkStroke: false },
      { locked: true },
      { hidden: true },
      { visible: false },
      { opacity: 0 },
    ])
      expect(canEraseCanvasInk(page([], fields), 'ink')).toBe(false);
    expect(canEraseCanvasInk({ ...page(), state: 'tombstone' }, 'ink')).toBe(false);
  });

  it('does not remove a referenced group child or a sibling', () => {
    expect(
      canEraseCanvasInk(
        page([
          { elementId: 'group', elementType: 'group', children: ['ink', 'label'] },
          { elementId: 'label', elementType: 'text' },
        ]),
        'ink',
      ),
    ).toBe(false);
  });

  it('must press and release the same stroke with the same pointer within four pixels', () => {
    const hit = { elementId: 'ink', x: 100, y: 100, pointerId: 1 };
    expect(isInkEraseClick(hit, { ...hit, x: 102 })).toBe(true);
    expect(isInkEraseClick(hit, { ...hit, x: 104 })).toBe(false);
    expect(isInkEraseClick(hit, { ...hit, elementId: 'other' })).toBe(false);
    expect(isInkEraseClick(hit, { ...hit, pointerId: 2 })).toBe(false);
    expect(isInkEraseClick(hit, null)).toBe(false);
  });
});
