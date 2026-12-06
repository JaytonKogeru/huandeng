// Same normalized geometry and clipping contract as Desktop markup-overlay.tsx.
const clip = (value) => Math.round(Math.min(1, Math.max(0, value)) * 1e4) / 1e4;
export function point(rect, x, y) {
  if (rect.width <= 0 || rect.height <= 0 || !Number.isFinite(x) || !Number.isFinite(y))
    return null;
  return [clip((x - rect.left) / rect.width), clip((y - rect.top) / rect.height)];
}
export function path(points) {
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
}
