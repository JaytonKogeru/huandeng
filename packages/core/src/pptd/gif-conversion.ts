import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { importImage } from './asset-import';
import { PptdError } from './types';
import { findVideoEncoder } from './video-encoder';
import { mp4Metadata } from './video-import';

const execute = promisify(execFile);
const inputLimit = 24 * 1024 * 1024;
const outputLimit = 12 * 1024 * 1024;
const maxSeconds = 8;
const fps = 12;
let converting = false;

export async function convertMp4ToGif(root: string, input: { name: unknown; base64: unknown }) {
  if (
    typeof input.name !== 'string' ||
    input.name.length > 180 ||
    !/\.mp4$/i.test(input.name) ||
    typeof input.base64 !== 'string' ||
    input.base64.length > (inputLimit * 4) / 3 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(input.base64)
  )
    throw new PptdError('INVALID_REQUEST', 'Choose a local H.264 MP4 at most 24 MiB.');
  const bytes = Buffer.from(input.base64, 'base64');
  if (
    !bytes.length ||
    bytes.length > inputLimit ||
    bytes.toString('base64').replace(/=+$/, '') !== input.base64.replace(/=+$/, '')
  )
    throw new PptdError('INVALID_REQUEST', 'Choose valid local MP4 bytes at most 24 MiB.');
  const meta = mp4Metadata(bytes);
  if (meta.width > 4096 || meta.height > 4096)
    throw new PptdError(
      'INVALID_REQUEST',
      'Converting to GIF supports MP4 video up to 4096 pixels on each side.',
    );
  if (converting)
    throw new PptdError(
      'INVALID_REQUEST',
      'A GIF conversion is already running. Wait for it to finish.',
    );
  converting = true;
  let work: string | undefined;
  try {
    const encoder = await findVideoEncoder();
    work = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-gif-'));
    const source = path.join(work, 'input.mp4');
    const target = path.join(work, 'output.gif');
    await fs.writeFile(source, bytes, { flag: 'wx' });
    try {
      await execute(
        encoder,
        [
          '-nostdin',
          '-hide_banner',
          '-loglevel',
          'error',
          '-protocol_whitelist',
          'file,pipe',
          '-threads',
          '2',
          '-max_pixels',
          '16777216',
          '-enable_drefs',
          '0',
          '-f',
          'mov',
          '-t',
          String(maxSeconds),
          '-i',
          source,
          '-filter_complex_threads',
          '1',
          '-filter_complex',
          `[0:v:0]fps=${fps},scale='min(480,iw)':'min(480,ih)':force_original_aspect_ratio=decrease:flags=lanczos,setsar=1,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer[v]`,
          '-map',
          '[v]',
          '-an',
          '-sn',
          '-dn',
          '-map_metadata',
          '-1',
          '-loop',
          '0',
          '-t',
          String(maxSeconds),
          '-fs',
          String(outputLimit),
          '-f',
          'gif',
          target,
        ],
        { timeout: 25000, maxBuffer: 128 * 1024, windowsHide: true },
      );
      const info = await fs.stat(target);
      if (info.size < 14 || info.size >= outputLimit)
        throw new Error('GIF exceeds its output bound');
    } catch {
      throw new PptdError(
        'INVALID_REQUEST',
        'This MP4 could not be converted into a GIF under the 12 MiB output limit.',
      );
    }
    const media = await importImage(root, {
      name: input.name
        .replace(/\\/g, '/')
        .split('/')
        .at(-1)!
        .replace(/\.mp4$/i, '.gif'),
      base64: (await fs.readFile(target)).toString('base64'),
    });
    return {
      ...media,
      conversion: { clipped: meta.durationMs > maxSeconds * 1000, maxSeconds, fps },
    };
  } finally {
    try {
      if (work) await fs.rm(work, { recursive: true, force: true });
    } finally {
      converting = false;
    }
  }
}
