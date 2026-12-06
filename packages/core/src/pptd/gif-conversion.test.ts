import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { convertMp4ToGif } from './gif-conversion';
import { findVideoEncoder } from './video-encoder';

const execute = promisify(execFile);
it('fails closed on fake MP4 before asking for an encoder or persisting anything', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-invalid-gif-'));
  try {
    await expect(
      convertMp4ToGif(dir, { name: 'bad.mp4', base64: Buffer.from('fake mp4').toString('base64') }),
    ).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(await fs.readdir(dir)).toEqual([]);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
it('uses the available local ffmpeg to import an animated generated GIF, not an MP4 or poster', async (ctx) => {
  const encoder = await findVideoEncoder().catch(() => undefined);
  if (!encoder) return ctx.skip();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-animated-gif-'));
  try {
    const file = path.join(dir, 'sample.mp4');
    await execute(
      encoder,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=640x360:rate=12',
        '-t',
        '1',
        '-an',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-y',
        file,
      ],
      { windowsHide: true, timeout: 15000 },
    );
    const output = await convertMp4ToGif(dir, {
      name: 'roundtrip.mp4',
      base64: (await fs.readFile(file)).toString('base64'),
    });
    expect(output.name).toBe('roundtrip.gif');
    expect(output.path).toMatch(/^media\/.+\.gif$/);
    expect([output.width, output.height]).toEqual([480, 270]);
    expect(output.conversion).toEqual({ clipped: false, maxSeconds: 8, fps: 12 });
    const decoded = await execute(
      encoder,
      ['-v', 'error', '-i', path.join(dir, output.path), '-f', 'framemd5', '-'],
      { windowsHide: true, timeout: 15000 },
    );
    const frames = decoded.stdout
      .split(/\r?\n/)
      .filter((line) => /^0,/.test(line))
      .map((line) => line.split(',').at(-1));
    expect(frames).toHaveLength(12);
    expect(new Set(frames).size).toBeGreaterThan(4);
    expect(await fs.readdir(path.join(dir, 'media/imported'))).toHaveLength(1);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}, 35000);

it('clips a long source without stretching a portrait video', async (ctx) => {
  const encoder = await findVideoEncoder().catch(() => undefined);
  if (!encoder) return ctx.skip();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-gif-portrait-'));
  try {
    const file = path.join(dir, 'long.mp4');
    await execute(
      encoder,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'testsrc2=size=96x160:rate=12',
        '-t',
        '8.5',
        '-an',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-y',
        file,
      ],
      { windowsHide: true, timeout: 15000 },
    );
    const output = await convertMp4ToGif(dir, {
      name: 'portrait.mp4',
      base64: (await fs.readFile(file)).toString('base64'),
    });
    expect([output.width, output.height]).toEqual([96, 160]);
    expect(output.conversion.clipped).toBe(true);
    const decoded = await execute(
      encoder,
      ['-v', 'error', '-i', path.join(dir, output.path), '-f', 'framemd5', '-'],
      { windowsHide: true, timeout: 15000 },
    );
    expect(decoded.stdout.split(/\r?\n/).filter((line) => /^0,/.test(line))).toHaveLength(96);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}, 35000);
