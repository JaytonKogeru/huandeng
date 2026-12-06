import { isDeepStrictEqual } from 'node:util';
import { annotationGeometryIsValid } from './annotation-paths';
import { isRasterPaintLayer } from './raster-paint-layer';
import { type PptdElement, PptdError, type SlideReviewAnnotation } from './types';

const KEYS = new Set([
  'id',
  'points',
  'strokes',
  'note',
  'resolved',
  'elementId',
  'pageRevision',
  'renderRevision',
]);
const REV = /^sha256:[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const invalid = (message: string): never => {
  throw new PptdError('INVALID_REQUEST', message);
};

export function validateSlideReviewAnnotations(
  value: unknown,
  previous: SlideReviewAnnotation[] | undefined,
  elements: readonly PptdElement[],
  pageRevision: string,
  renderRevision: string | null,
): void {
  if (!Array.isArray(value) || value.length > 64)
    invalid('A slide supports at most 64 annotations.');
  const ids = new Set<string>();
  const existing = new Map(
    (Array.isArray(previous) ? previous : [])
      .filter((mark) => mark && typeof mark.id === 'string')
      .map((mark) => [mark.id, mark]),
  );
  for (const entry of value as unknown[]) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
      invalid('Invalid slide annotation.');
    const mark = entry as SlideReviewAnnotation;
    if (
      Object.keys(mark).some((key) => !KEYS.has(key)) ||
      typeof mark.id !== 'string' ||
      !ID.test(mark.id) ||
      ids.has(mark.id) ||
      typeof mark.note !== 'string' ||
      mark.note.length > 500 ||
      (mark.resolved !== undefined && typeof mark.resolved !== 'boolean') ||
      (mark.elementId !== undefined &&
        (typeof mark.elementId !== 'string' ||
          !mark.elementId.length ||
          mark.elementId.length > 256)) ||
      typeof mark.pageRevision !== 'string' ||
      !REV.test(mark.pageRevision) ||
      typeof mark.renderRevision !== 'string' ||
      !REV.test(mark.renderRevision) ||
      !annotationGeometryIsValid(mark.points, mark.strokes)
    )
      invalid('Invalid slide annotation fields or normalized points.');
    ids.add(mark.id);
    if (isDeepStrictEqual(existing.get(mark.id), mark)) continue;
    const old = existing.get(mark.id);
    if (old && isDeepStrictEqual({ ...old, resolved: undefined }, { ...mark, resolved: undefined }))
      continue;
    if (mark.pageRevision !== pageRevision || mark.renderRevision !== renderRevision)
      throw new PptdError('REVISION_CONFLICT', 'The slide changed; refresh the annotation anchor.');
    if (
      mark.elementId &&
      !elements.some(
        (element) => element.elementId === mark.elementId && !isRasterPaintLayer(element),
      )
    )
      throw new PptdError(
        'TARGET_NOT_FOUND',
        'The annotation target is no longer an editable native object.',
      );
  }
}
