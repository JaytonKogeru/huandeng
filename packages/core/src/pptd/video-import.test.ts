import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { validateElement } from './codec';
import { assetSources } from './export-environment';
import { PNG_FIXTURE } from './fixtures.test-utils';
import { videoPlayback, videoPoster } from './video-element';
import { importVideo, mp4Metadata } from './video-import';

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true });
});

function box(type: string, ...parts: Buffer[]) {
  const payload = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(payload.length + 8);
  header.write(type, 4, 'ascii');
  return Buffer.concat([header, payload]);
}

function container(codec = 'avc1', external = false) {
  const mdhd = Buffer.alloc(24);
  mdhd.writeUInt32BE(1000, 12);
  mdhd.writeUInt32BE(2000, 16);
  const hdlr = Buffer.alloc(24);
  hdlr.write('vide', 8);
  const sample = Buffer.alloc(78);
  sample.writeUInt16BE(1, 6);
  sample.writeUInt16BE(320, 24);
  sample.writeUInt16BE(180, 26);
  const count = Buffer.from([0, 0, 0, 0, 0, 0, 0, 1]);
  const dref = box('dref', count, box('url ', Buffer.from([0, 0, 0, external ? 0 : 1])));
  const stsd = box(
    'stsd',
    count,
    box(codec, sample, box('avcC', Buffer.from([1, 66, 0, 30, 255, 225, 0]))),
  );
  const minf = box('minf', box('dinf', dref), box('stbl', stsd));
  return Buffer.concat([
    box('ftyp', Buffer.from('isom0000isomavc1')),
    box('moov', box('trak', box('mdia', box('mdhd', mdhd), box('hdlr', hdlr), minf))),
    box('mdat', Buffer.from([1, 2, 3])),
  ]);
}

describe('local MP4 import and native video objects', () => {
  it('reads a real H.264 encoded MP4 fixture', async () => {
    expect(
      mp4Metadata(await fs.readFile(new URL('./fixtures/video-test.mp4', import.meta.url))),
    ).toEqual({ width: 160, height: 90, durationMs: 3000 });
  });
  it('reads supported container metadata and rejects truncation, unsupported codecs and external references', () => {
    expect(mp4Metadata(container())).toEqual({ width: 320, height: 180, durationMs: 2000 });
    expect(() => mp4Metadata(container().subarray(0, -1))).toThrow();
    expect(() => mp4Metadata(container('hvc1'))).toThrow('H.264');
    expect(() => mp4Metadata(container('avc1', true))).toThrow('self-contained');
  });
  it('preserves and deduplicates original bytes and validates the poster before storing the movie', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-video-'));
    roots.push(root);
    const input = {
      name: 'scene.mp4',
      base64: container().toString('base64'),
      poster: { name: 'frame.png', base64: Buffer.from(PNG_FIXTURE).toString('base64') },
    };
    const first = await importVideo(root, input);
    const second = await importVideo(root, input);
    expect(first).toEqual(second);
    expect(await fs.readFile(path.join(root, first.path))).toEqual(container());
    expect(new Uint8Array(await fs.readFile(path.join(root, first.poster.path)))).toEqual(
      PNG_FIXTURE,
    );
    expect(await fs.readdir(path.join(root, 'media/imported'))).toHaveLength(2);
    await expect(
      importVideo(root, {
        ...input,
        poster: { name: 'bad.png', base64: Buffer.from('bad').toString('base64') },
      }),
    ).rejects.toThrow();
  });
  it('requires portable source and poster fields and defaults to muted manual playback', () => {
    const element = {
      elementId: 'clip',
      elementType: 'video',
      src: 'media/clip.mp4',
      poster: { src: 'media/frame.png' },
      bounds: [0, 0, 320, 180] as [number, number, number, number],
    };
    expect(() => validateElement(element)).not.toThrow();
    expect(videoPlayback(element)).toEqual({ muted: true, loop: false });
    expect([...assetSources(element)]).toEqual(['media/clip.mp4', 'media/frame.png']);
    expect(videoPoster(element)).toMatchObject({ elementType: 'image', src: 'media/frame.png' });
    for (const fields of [
      { src: 'https://example.org/clip.mp4' },
      { src: 'media/../clip.mp4' },
      { poster: {} },
      { playback: { autoplay: true } },
      { playback: { muted: 'no' } },
    ])
      expect(() => validateElement({ ...element, ...fields })).toThrow();
  });
});
