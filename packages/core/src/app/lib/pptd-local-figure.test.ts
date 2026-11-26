import { describe, expect, it } from 'vitest';
import { customShapeGeometry } from '../../pptd/custom-shape-ooxml';
import { readLocalFigure } from './pptd-local-figure';

const make = (atoms: unknown[], status = 'ready') =>
  JSON.stringify({
    version: 1,
    viewBox: [10, 20, 100, 80],
    atoms,
    review: { status, warnings: ['Compare with the original.'] },
  });
const path = {
  kind: 'path',
  bounds: [20, 30, 30, 30],
  fill: '#116677',
  stroke: 'none',
  contours: [
    [['M', [20, 30]], ['C', [25, 30], [40, 30], [50, 30]], ['L', [50, 60]], ['L', [20, 60]], ['Z']],
    [['M', [28, 38]], ['L', [28, 51]], ['L', [40, 51]], ['L', [40, 38]], ['Z']],
  ],
};
describe('offline figure insertion', () => {
  it('keeps OCR as native text and curves/holes as one separately editable shape', () => {
    const candidate = readLocalFigure(
      make(
        [
          path,
          {
            kind: 'text',
            position: [40, 44],
            size: 10,
            fill: '#123456',
            text: 'α–β',
            font: 'Arial',
            align: 'middle',
          },
        ],
        'review',
      ),
      [960, 540],
    );
    expect(candidate.needsReview).toBe(true);
    expect(candidate.textCount).toBe(1);
    const [shape, text] = candidate.elements;
    expect(shape.elementType).toBe('shape');
    expect(shape.shapeName).toBe('custom');
    expect(text.content).toMatchObject({
      text: 'α–β',
      align: ['center', 'top'],
      fontFamily: 'Arial',
    });
    const xml = customShapeGeometry(shape.path, shape.viewBox);
    expect(xml).toContain('<a:cubicBezTo>');
    expect(xml.match(/<a:close\/>/g)).toHaveLength(2);
    expect(xml.match(/<a:path w=/g)).toHaveLength(1);
  });
  it('rejects malformed input before editor insertion', () => {
    expect(() =>
      readLocalFigure(
        make([
          {
            ...path,
            contours: [
              [
                ['M', [0, 2]],
                ['X', [1, 2]],
              ],
            ],
          },
        ]),
        [960, 540],
      ),
    ).toThrow();
    expect(() => readLocalFigure(make([{ ...path, fill: 'url(test)' }]), [960, 540])).toThrow();
    expect(() => customShapeGeometry('M 0 0 C 1 1 2 bad 3 3', [10, 10])).toThrow();
    expect(() => customShapeGeometry('M 0 0 Z Z', [10, 10])).toThrow();
  });
});
