import { describe, expect, it } from 'vitest';
import { createInkElement } from './pptd-ink';

describe('native freehand paths', () => {
  it('retains the intermediate point, clamps to the page, and writes an editable PPTD line', () => {
    expect(
      createInkElement(
        [
          { x: -5, y: 14 },
          { x: 8, y: 20 },
          { x: 12, y: 32 },
        ],
        [10, 25],
        'ink',
      ),
    ).toMatchObject({
      elementId: 'ink',
      elementType: 'line',
      inkStroke: true,
      points: expect.stringMatching(/^0,\d*\.?\d+ 8,\d*\.?\d+ 10,\d*\.?\d+$/),
      inkOutline: expect.any(String),
      opacity: 1,
    });
  });
  it('creates a closed-ready, translucent outline using the marker width and color', () => {
    const marker = createInkElement(
      [
        { x: 10, y: 20 },
        { x: 30, y: 20 },
        { x: 50, y: 20 },
      ],
      [100, 100],
      'marker',
      { color: '#e4b524', width: 18, preset: 'marker' },
    );
    expect(marker).toMatchObject({
      inkPreset: 'marker',
      opacity: 0.36,
      border: { width: 18, color: '#e4b524' },
    });
    expect(String(marker?.inkOutline).split(' ').length).toBeGreaterThan(4);
    expect(marker?.bounds?.[3]).toBeGreaterThan(10);
  });
  it('does not create an object on a click or repeated sample', () => {
    expect(
      createInkElement(
        [
          { x: 1, y: 1 },
          { x: 1, y: 1 },
        ],
        [10, 10],
        'ink',
      ),
    ).toBeNull();
  });
});
