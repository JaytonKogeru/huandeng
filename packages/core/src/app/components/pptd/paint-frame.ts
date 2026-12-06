export { paintCanvasSize } from '../../../pptd/paint-canvas-size';

export type PaintFrameMessage =
  | { type: 'huandeng-paint:ready' }
  | { type: 'huandeng-paint:dirty'; dirty: boolean }
  | { type: 'huandeng-paint:open-error'; error: string }
  | { type: 'huandeng-paint:recovery-validated'; id: number; error?: string }
  | { type: 'huandeng-paint:save'; png: ArrayBuffer; psd: ArrayBuffer };

export function paintFrameMessage(
  event: Pick<MessageEvent, 'source' | 'origin' | 'data'>,
  frame: Window | null,
  origin: string,
): PaintFrameMessage | null {
  if (!frame || event.source !== frame || event.origin !== origin || !event.data) return null;
  const { type, png, psd } = event.data;
  if (type === 'huandeng-paint:ready') return { type };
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
    png instanceof ArrayBuffer &&
    psd instanceof ArrayBuffer &&
    png.byteLength &&
    psd.byteLength
  )
    return { type, png, psd };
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
