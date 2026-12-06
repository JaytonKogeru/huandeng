import { owningGroupId } from '../../pptd/grouping';
import type { PageSnapshot } from '../../pptd/types';
import type { CanvasPoint } from './pptd-insertion';

export function canEraseCanvasInk(page: PageSnapshot, elementId: string): boolean {
  if (page.state !== 'active') return false;
  const element = page.data.elements.find((item) => item.elementId === elementId);
  if (
    element?.elementType !== 'line' ||
    element.inkStroke !== true ||
    element.locked === true ||
    element.hidden === true ||
    element.visible === false ||
    (typeof element.opacity === 'number' && element.opacity <= 0)
  )
    return false;
  // The native remove operation protects references. Do not implicitly ungroup ink.
  try {
    return owningGroupId(page.data.elements, elementId) === null;
  } catch {
    return false;
  }
}

export type InkEraseHit = CanvasPoint & { pointerId: number; elementId: string };
export function isInkEraseClick(start: InkEraseHit | null, end: InkEraseHit | null): boolean {
  return Boolean(
    start &&
      end &&
      start.pointerId === end.pointerId &&
      start.elementId === end.elementId &&
      Math.hypot(end.x - start.x, end.y - start.y) < 4,
  );
}
