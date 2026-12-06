import { type PageSnapshot, type PptdElement, PptdError } from './types';

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function localMedia(value: unknown, extension: RegExp): value is string {
  return (
    typeof value === 'string' &&
    /^(?:media|assets)\//.test(value) &&
    !value.includes('\\') &&
    !value.split('/').some((part) => !part || part === '.' || part === '..') &&
    ![...value].some((character) => character.charCodeAt(0) < 32) &&
    !/[?#]/u.test(value) &&
    extension.test(value)
  );
}

export function validateVideoElement(element: PptdElement): void {
  const poster = object(element.poster);
  const playback = object(element.playback);
  if (!localMedia(element.src, /\.mp4$/i) || !localMedia(poster.src, /\.(?:png|jpe?g)$/i))
    throw new PptdError(
      'INVALID_DOCUMENT',
      'A video needs a local MP4 src and a PNG/JPEG poster.src in media/ or assets/.',
    );
  if (
    element.playback !== undefined &&
    (!element.playback ||
      typeof element.playback !== 'object' ||
      Array.isArray(element.playback) ||
      Object.entries(playback).some(
        ([key, value]) => !['muted', 'loop'].includes(key) || typeof value !== 'boolean',
      ))
  )
    throw new PptdError('INVALID_DOCUMENT', 'Video playback accepts only muted and loop booleans.');
  const fit = object(element.fit).mode;
  if (fit !== undefined && !['contain', 'cover', 'fill'].includes(String(fit)))
    throw new PptdError('INVALID_DOCUMENT', 'Video fit must be contain, cover or fill.');
}

export function videoPoster(element: PptdElement): PptdElement {
  const poster = object(element.poster);
  return {
    ...element,
    elementType: 'image',
    src: poster.src,
    sourceName: poster.sourceName ?? element.sourceName,
    alt: element.alt ?? element.sourceName ?? 'Video poster',
    fit: element.fit ?? { mode: 'contain' },
  };
}

export function videoPlayback(element: PptdElement) {
  const playback = object(element.playback);
  return { muted: playback.muted !== false, loop: playback.loop === true };
}

export function videoPosterWarnings(pages: PageSnapshot[]) {
  return pages
    .filter((page) => page.state === 'active')
    .flatMap((page) =>
      page.data.elements
        .filter((element) => element.elementType === 'video')
        .map((element) => ({
          code: 'VIDEO_POSTER_ONLY',
          severity: 'warning' as const,
          pageId: page.pageId,
          ...(page.occurrenceId ? { occurrenceId: page.occurrenceId } : {}),
          elementId: element.elementId,
          message: '视频对象导出为封面图片；可播放的原始 MP4 保留在 PPTD 项目中。',
        })),
    );
}
