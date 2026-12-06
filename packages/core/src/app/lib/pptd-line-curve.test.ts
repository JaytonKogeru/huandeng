import { describe, expect, it } from 'vitest';
import type { PptdElement } from '../../pptd/types';
import {
  editableCurvePoints,
  lineBendPercent,
  lineControlPatch,
  lineCurvePatch,
  lineSvgPath,
} from './pptd-line-curve';

function line(bounds: [number, number, number, number], points: string): PptdElement {
  return {
    elementId: 'L',
    elementType: 'line',
    bounds,
    points,
    viewBox: [bounds[2], bounds[3]],
    arrow: [null, 'arrow'],
  };
}
describe('editable Bezier line geometry', () => {
  it('converts a horizontal line to a bounded curve without moving endpoints', () => {
    const source = line([100, 200, 200, 1], '0,0.5 200,0.5');
    const next = lineCurvePatch(source, 'smooth', 30);
    expect(next.curve).toBe('smooth');
    expect(next.bounds).toEqual([100, 140.5, 200, 60]);
    expect(next.points).toBe('0,60 100,0 200,60');
    expect(lineSvgPath({ ...source, ...next })).toContain(' Q');
    expect(lineBendPercent({ ...source, ...next })).toBe(30);
    expect(source.points).toBe('0,0.5 200,0.5');
  });
  it('supports signed bends, vertical lines and straight conversion', () => {
    const original = line([20, 30, 1, 100], '0.5,0 0.5,100');
    const bent = lineCurvePatch(original, 'smooth', -50);
    expect(bent.bounds?.[2]).toBeGreaterThan(1);
    expect(lineBendPercent({ ...original, ...bent })).toBe(-50);
    const straight = lineCurvePatch({ ...original, ...bent }, 'sharp');
    expect((straight.points as string).split(' ')).toHaveLength(2);
  });
  it('keeps curve controls on the page when inserted near an edge', () => {
    const source = line([0, 0, 80, 1], '0,0.5 80,0.5');
    const patch = lineCurvePatch(source, 'smooth', 50, [80, 60]);
    expect(patch.bounds?.[1]).toBeGreaterThanOrEqual(0);
    expect((patch.points as string).split(' ')).toHaveLength(3);
  });
});

describe('canvas line controls', () => {
  it('bends a straight line without moving the two endpoint coordinates', () => {
    const source = line([100, 200, 200, 1], '0,0.5 200,0.5');
    const next = lineControlPatch(source, 1, { x: 210, y: 150 });
    expect(next).toBeDefined();
    const before = editableCurvePoints(source);
    expect(editableCurvePoints({ ...source, ...next })).toEqual([
      before[0],
      { x: 210, y: 150 },
      before[2],
    ]);
  });
  it('retains cubic topology, endpoints, and the other control when dragging', () => {
    const source: PptdElement = {
      ...line([10, 20, 100, 100], '0,0 10,30 60,50 100,100'),
      curve: 'smooth',
    };
    const before = editableCurvePoints(source);
    const patch = lineControlPatch(source, 1, { x: 42, y: 63 });
    expect(editableCurvePoints({ ...source, ...patch })).toEqual([
      before[0],
      { x: 42, y: 63 },
      before[2],
      before[3],
    ]);
    expect(lineSvgPath({ ...source, ...patch })).toContain(' C');
    expect(source.points).toBe('0,0 10,30 60,50 100,100');
  });
  it('leaves ink and unsupported geometry untouched', () => {
    const source = line([0, 0, 100, 100], '0,0 100,100');
    for (const element of [
      { ...source, inkStroke: true },
      { ...source, rotation: 30 },
      { ...source, path: 'M0,0 A1,1 0 0 1 100,100' },
    ]) {
      expect(lineControlPatch(element, 1, { x: 10, y: 20 })).toBeUndefined();
    }
  });
});
