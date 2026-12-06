import { getStroke } from 'perfect-freehand';
import type { PageSize, PptdElement } from '../../pptd/types';
import type { CanvasPoint } from './pptd-insertion';

export type InkStyle = { color: string; width: number; preset: 'pen' | 'marker' };
export const defaultInkStyle: InkStyle = { color: '#253c36', width: 5, preset: 'pen' };
type Sample = CanvasPoint & { pressure?: number };

export function createInkElement(
  samples: Sample[],
  size: PageSize,
  elementId: string,
  style: InkStyle = defaultInkStyle,
): PptdElement | null {
  const clamp = (v: number, max: number) => Math.max(0, Math.min(v, max));
  const clean = samples
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
    .map((p) => ({ ...p, x: clamp(p.x, size[0]), y: clamp(p.y, size[1]) }));
  const points = clean.filter(
    (p, i) => i === 0 || p.x !== clean[i - 1].x || p.y !== clean[i - 1].y,
  );
  if (points.length < 2) return null;
  const marker = style.preset === 'marker';
  const outline = getStroke(
    points.map(({ x, y, pressure }) => [x, y, pressure ?? 0.5]),
    {
      size: style.width,
      thinning: marker ? 0 : 0.5,
      smoothing: 0.65,
      streamline: 0.4,
      simulatePressure: !points.some((p) => p.pressure !== undefined),
      last: true,
    },
  ).map(([x, y]) => ({ x: clamp(x, size[0]), y: clamp(y, size[1]) }));
  if (outline.length < 3) return null;
  const geometry = [...points, ...outline];
  const x = Math.min(...geometry.map((p) => p.x));
  const y = Math.min(...geometry.map((p) => p.y));
  const w = Math.max(1, Math.ceil(Math.max(...geometry.map((p) => p.x)) - x));
  const h = Math.max(1, Math.ceil(Math.max(...geometry.map((p) => p.y)) - y));
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const local = (pts: CanvasPoint[]) =>
    pts.map((p) => round(p.x - x) + ',' + round(p.y - y)).join(' ');
  return {
    elementId,
    elementType: 'line',
    inkStroke: true,
    inkAuthor: 'human',
    inkOutline: local(outline),
    inkPreset: style.preset,
    opacity: marker ? 0.36 : 1,
    bounds: [x, y, w, h],
    viewBox: [w, h],
    points: local(points),
    border: { width: style.width, color: style.color },
  };
}
