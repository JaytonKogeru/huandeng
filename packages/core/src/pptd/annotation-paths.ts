import type { SlideReviewAnnotation } from './types';

export const MAX_ANNOTATION_PATHS = 16;
export const MAX_ANNOTATION_POINTS = 1024;
export const MAX_ANNOTATION_POINTS_PER_PATH = 256;

/** Older records contain a single points array; extra strokes never join the first path. */
export function annotationPaths(mark: Pick<SlideReviewAnnotation, 'points' | 'strokes'>) {
  return [mark.points, ...(mark.strokes ?? [])];
}

function pathIsValid(path: unknown): path is [number, number][] {
  if (!Array.isArray(path) || path.length < 2 || path.length > MAX_ANNOTATION_POINTS_PER_PATH)
    return false;
  for (const point of path) {
    if (!Array.isArray(point) || point.length !== 2) return false;
    const [x, y] = point;
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      x < 0 ||
      x > 1 ||
      y < 0 ||
      y > 1
    )
      return false;
  }
  return true;
}

export function annotationGeometryIsValid(points: unknown, strokes: unknown): boolean {
  if (!pathIsValid(points)) return false;
  if (strokes === undefined) return true;
  if (!Array.isArray(strokes) || strokes.length === 0 || strokes.length >= MAX_ANNOTATION_PATHS)
    return false;
  let total = points.length;
  for (const stroke of strokes) {
    if (!pathIsValid(stroke)) return false;
    total += stroke.length;
    if (total > MAX_ANNOTATION_POINTS) return false;
  }
  return true;
}
