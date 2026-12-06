/** Shared canvas dimensions for Desktop, Companion and the bound raster writer. */
export function paintCanvasSize([width, height]: readonly [number, number]): [number, number] {
  const scale = Math.min(1, 2048 / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}
