import { importImage, persistImportedAsset } from './asset-import';
import { imageFormat } from './export-images';
import { PptdError } from './types';

interface Box {
  type: string;
  start: number;
  end: number;
}

function invalid(message = 'Choose a complete local H.264 MP4 file.'): never {
  throw new PptdError('INVALID_REQUEST', message);
}

function boxes(bytes: Buffer, start = 0, end = bytes.length): Box[] {
  const result: Box[] = [];
  while (start < end) {
    if (start + 8 > end || result.length >= 10000) invalid();
    const size = bytes.readUInt32BE(start);
    const header = size === 1 ? 16 : 8;
    if (start + header > end) invalid();
    const length = size === 1 ? Number(bytes.readBigUInt64BE(start + 8)) : size || end - start;
    if (!Number.isSafeInteger(length) || length < header || start + length > end) invalid();
    result.push({
      type: bytes.toString('ascii', start + 4, start + 8),
      start: start + header,
      end: start + length,
    });
    start += length;
  }
  return result;
}

function child(bytes: Buffer, parent: Box, type: string): Box {
  const matches = boxes(bytes, parent.start, parent.end).filter((box) => box.type === type);
  if (matches.length !== 1) invalid();
  return matches[0];
}

export function mp4Metadata(bytes: Buffer) {
  const top = boxes(bytes);
  const ftyp = top.find((box) => box.type === 'ftyp');
  const moov = top.filter((box) => box.type === 'moov');
  if (
    !ftyp ||
    ftyp.end - ftyp.start < 8 ||
    moov.length !== 1 ||
    !top.some((box) => box.type === 'mdat' && box.end > box.start)
  )
    invalid();
  const brands = bytes.toString('ascii', ftyp.start, ftyp.end);
  if (!/(?:isom|iso[2-9]|mp4[12]|avc1|M4V )/.test(brands)) invalid();
  let video: { width: number; height: number; durationMs: number } | undefined;
  for (const trak of boxes(bytes, moov[0].start, moov[0].end).filter(
    (box) => box.type === 'trak',
  )) {
    const mdia = child(bytes, trak, 'mdia');
    const hdlr = child(bytes, mdia, 'hdlr');
    if (hdlr.end - hdlr.start < 12) invalid();
    const minf = child(bytes, mdia, 'minf');
    const dref = child(bytes, child(bytes, minf, 'dinf'), 'dref');
    if (dref.end - dref.start < 8) invalid();
    const refs = boxes(bytes, dref.start + 8, dref.end);
    if (
      !refs.length ||
      refs.length !== bytes.readUInt32BE(dref.start + 4) ||
      refs.some(
        (ref) =>
          ref.type !== 'url ' || ref.end - ref.start !== 4 || bytes.readUInt32BE(ref.start) !== 1,
      )
    )
      invalid('Import a self-contained MP4 without external media references.');
    if (bytes.toString('ascii', hdlr.start + 8, hdlr.start + 12) !== 'vide') continue;
    if (video) invalid('Import an MP4 with one video track.');
    const stsd = child(bytes, child(bytes, minf, 'stbl'), 'stsd');
    if (stsd.end - stsd.start < 8) invalid();
    const samples = boxes(bytes, stsd.start + 8, stsd.end);
    if (
      samples.length !== 1 ||
      bytes.readUInt32BE(stsd.start + 4) !== 1 ||
      !['avc1', 'avc3'].includes(samples[0].type)
    )
      invalid('This MP4 codec is unsupported. Use H.264 (AVC) video.');
    const sample = samples[0];
    if (
      sample.end - sample.start < 78 ||
      bytes.readUInt16BE(sample.start + 6) !== 1 ||
      !boxes(bytes, sample.start + 78, sample.end).some(
        (box) => box.type === 'avcC' && box.end - box.start >= 7,
      )
    )
      invalid();
    const width = bytes.readUInt16BE(sample.start + 24);
    const height = bytes.readUInt16BE(sample.start + 26);
    const mdhd = child(bytes, mdia, 'mdhd');
    const version = bytes[mdhd.start];
    if (![0, 1].includes(version) || mdhd.end - mdhd.start < (version === 1 ? 32 : 20)) invalid();
    const timescale = bytes.readUInt32BE(mdhd.start + (version === 1 ? 20 : 12));
    const duration =
      version === 1
        ? Number(bytes.readBigUInt64BE(mdhd.start + 24))
        : bytes.readUInt32BE(mdhd.start + 16);
    const durationMs = Math.round((duration / timescale) * 1000);
    if (!width || !height || !timescale || !Number.isSafeInteger(durationMs) || durationMs <= 0)
      invalid();
    video = { width, height, durationMs };
  }
  if (!video) invalid('The MP4 has no supported video track.');
  return video;
}

export async function importVideo(root: string, input: Record<string, unknown>) {
  if (
    typeof input.name !== 'string' ||
    !input.name.trim() ||
    input.name.length > 180 ||
    typeof input.base64 !== 'string' ||
    input.base64.length > 90 * 1024 * 1024 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(input.base64)
  )
    invalid('Choose a local H.264 MP4 smaller than 64 MiB.');
  const bytes = Buffer.from(input.base64, 'base64');
  if (
    !bytes.length ||
    bytes.length > 64 * 1024 * 1024 ||
    bytes.toString('base64').replace(/=+$/, '') !== input.base64.replace(/=+$/, '')
  )
    invalid();
  const metadata = mp4Metadata(bytes);
  const poster = input.poster as { name?: unknown; base64?: unknown } | undefined;
  if (!poster || typeof poster.base64 !== 'string' || poster.base64.length > 12 * 1024 * 1024)
    invalid('A PNG or JPEG video poster smaller than 8 MiB is required.');
  const posterBytes = Buffer.from(poster.base64, 'base64');
  if (
    posterBytes.length > 8 * 1024 * 1024 ||
    !['png', 'jpeg'].includes(imageFormat(posterBytes) ?? '')
  )
    invalid('A PNG or JPEG video poster smaller than 8 MiB is required.');
  const importedPoster = await importImage(root, { name: poster.name, base64: poster.base64 });
  const asset = await persistImportedAsset(root, bytes, 'mp4');
  return {
    ...asset,
    name: input.name.replace(/\\/g, '/').split('/').at(-1) ?? 'video.mp4',
    ...metadata,
    poster: importedPoster,
  };
}
