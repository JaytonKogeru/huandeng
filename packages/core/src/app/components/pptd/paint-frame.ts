import { PptdClientError } from '@/lib/pptd-backend';
import type { PaintCommandResult } from '../../../pptd/paint-commands';

export { paintCanvasSize } from '../../../pptd/paint-canvas-size';

export type PaintFrameMessage =
  | { type: 'huandeng-paint:command-result'; id: string; result: PaintCommandResult; error?: never }
  | {
      type: 'huandeng-paint:command-result';
      id: string;
      error: string;
      code: string;
      result?: never;
    }
  | { type: 'huandeng-paint:ready' }
  | { type: 'huandeng-paint:dirty'; dirty: boolean }
  | { type: 'huandeng-paint:open-error'; error: string }
  | { type: 'huandeng-paint:recovery-validated'; id: number; error?: string }
  | { type: 'huandeng-paint:snapshot-result'; id: number; psd: ArrayBuffer; error?: never }
  | { type: 'huandeng-paint:snapshot-result'; id: number; error: string; psd?: never }
  | { type: 'huandeng-paint:save'; id: string; png: ArrayBuffer; psd: ArrayBuffer };

export function paintFrameMessage(
  event: Pick<MessageEvent, 'source' | 'origin' | 'data'>,
  frame: Window | null,
  origin: string,
): PaintFrameMessage | null {
  if (!frame || event.source !== frame || event.origin !== origin || !event.data) return null;
  const { type, id, png, psd } = event.data;
  if (type === 'huandeng-paint:command-result' && typeof id === 'string' && id.length <= 160) {
    if (typeof event.data.error === 'string' && typeof event.data.code === 'string')
      return { type, id, error: event.data.error, code: event.data.code };
    const result = event.data.result;
    if (
      result &&
      typeof result === 'object' &&
      typeof result.paintRevision === 'string' &&
      Array.isArray(result.layers)
    )
      return { type, id, result };
    return null;
  }
  if (type === 'huandeng-paint:ready') return { type };
  if (type === 'huandeng-paint:snapshot-result' && Number.isSafeInteger(id)) {
    if (typeof event.data.error === 'string' && psd === undefined)
      return { type, id, error: event.data.error };
    if (event.data.error === undefined && psd instanceof ArrayBuffer && psd.byteLength)
      return { type, id, psd };
    return null;
  }
  if (
    type === 'huandeng-paint:recovery-validated' &&
    Number.isSafeInteger(event.data.id) &&
    (event.data.error === undefined || typeof event.data.error === 'string')
  )
    return { type, id: event.data.id, error: event.data.error };
  if (type === 'huandeng-paint:dirty' && typeof event.data.dirty === 'boolean')
    return { type, dirty: event.data.dirty };
  if (type === 'huandeng-paint:open-error' && typeof event.data.error === 'string')
    return { type, error: event.data.error };
  if (
    type === 'huandeng-paint:save' &&
    typeof id === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) &&
    png instanceof ArrayBuffer &&
    psd instanceof ArrayBuffer &&
    png.byteLength &&
    psd.byteLength
  )
    return { type, id, png, psd };
  return null;
}

export function encodePaintBytes(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x6000)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x6000));
  return btoa(binary);
}

export function decodePaintBytes(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let offset = 0; offset < bytes.length; offset++) bytes[offset] = binary.charCodeAt(offset);
  return bytes.buffer;
}

const rejectedSaveCodes = new Set([
  'REVISION_CONFLICT',
  'MISSING_PRECONDITION',
  'TARGET_NOT_FOUND',
  'AMBIGUOUS_ID',
  'INVALID_DOCUMENT',
  'INVALID_REQUEST',
  'UNSUPPORTED_SOURCE_EDIT',
  'REQUEST_ID_REUSE',
  'READ_ONLY',
  'WRITER_LOCKED',
  'PATH_OUTSIDE_PROJECT',
]);

export function paintSaveWasRejected(error: unknown, previouslyAmbiguous = false): boolean {
  // A later rejection cannot establish whether an earlier, unanswered request committed.
  return (
    !previouslyAmbiguous &&
    error instanceof PptdClientError &&
    error.status >= 400 &&
    error.status < 500 &&
    rejectedSaveCodes.has(error.code)
  );
}
