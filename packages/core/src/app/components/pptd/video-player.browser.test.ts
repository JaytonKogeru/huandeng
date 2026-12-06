import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Browser } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { byteRange } from '../../../pptd/byte-range';
import { openBrowser } from '../../../pptd/export-environment';
import { PNG_FIXTURE } from '../../../pptd/fixtures.test-utils';

const coreRoot = fileURLToPath(new URL('../../../../', import.meta.url)).replace(/\\/g, '/');
const harnessId = `${coreRoot}video-harness.js`;
const harness = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { PptdPageRenderer } from '/src/app/components/pptd/renderer.tsx';
import { prepareLocalVideo } from '/src/app/lib/pptd-video-import.ts';
const root = createRoot(document.querySelector('#app'));
const page={pageId:'video',path:'video.page',state:'active',metadata:{},data:{elements:[{elementId:'clip',elementType:'video',src:'media/clip.mp4',poster:{src:'media/poster.png'},bounds:[0,0,480,270]}]}};
window.advanceCount=0; window.keyCount=0;
window.renderVideo=(mode,active=true)=>root.render(React.createElement('div',{onClick:()=>window.advanceCount++,onKeyDown:()=>window.keyCount++},React.createElement(PptdPageRenderer,{page,size:[480,270],assetUrl:s=>'/'+s,mediaMode:mode,mediaActive:active})));
window.prepareVideo=async()=>prepareLocalVideo(new File([await (await fetch('/media/clip.mp4')).blob()],'source.mp4',{type:'video/mp4'}));
window.renderVideo('poster');
`;
let browser: Browser;
let server: ViteDevServer;
let baseUrl: string;

beforeAll(async () => {
  const clip = await fs.readFile(new URL('../../../pptd/fixtures/video-test.mp4', import.meta.url));
  server = await createServer({
    root: coreRoot,
    configFile: false,
    optimizeDeps: { entries: [] },
    resolve: { alias: { '@': `${coreRoot}src/app` } },
    server: { host: '127.0.0.1', port: 0 },
    plugins: [
      {
        name: 'video-test',
        resolveId: (id) => (id === '/video-harness.js' ? harnessId : undefined),
        load: (id) => (id === harnessId ? harness : undefined),
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.url === '/') {
              res.setHeader('content-type', 'text/html');
              res.end(
                '<!doctype html><html><body style="margin:0"><div id="app"></div><script type="module" src="/video-harness.js"></script></body></html>',
              );
            } else if (req.url?.startsWith('/media/clip.mp4')) {
              const range = byteRange(req.headers.range, clip.length);
              res.setHeader('content-type', 'video/mp4');
              res.setHeader('accept-ranges', 'bytes');
              if (range) {
                res.statusCode = 206;
                res.setHeader('content-range', `bytes ${range.start}-${range.end}/${clip.length}`);
              }
              res.end(range ? clip.subarray(range.start, range.end + 1) : clip);
            } else if (req.url?.startsWith('/media/poster.png')) {
              res.setHeader('content-type', 'image/png');
              res.end(PNG_FIXTURE);
            } else next();
          });
        },
      },
    ],
  });
  await server.listen();
  baseUrl = server.resolvedUrls?.local[0] ?? '';
  browser = await openBrowser();
}, 60000);
afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe('real local MP4 playback', () => {
  it('uses a still poster by default, decodes and seeks in playback, isolates controls, and pauses when inactive', async () => {
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl);
      await page.locator('img').waitFor();
      expect(await page.locator('video').count()).toBe(0);
      await page.evaluate('window.renderVideo("playback")');
      const video = page.locator('video');
      await video.waitFor();
      await page.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2);
      expect(
        await video.evaluate((node: HTMLVideoElement) => ({
          muted: node.muted,
          paused: node.paused,
          width: node.videoWidth,
          controls: node.controls,
        })),
      ).toEqual({ muted: true, paused: true, width: 160, controls: true });
      await video.evaluate((node: HTMLVideoElement) => node.play());
      await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 0.15);
      await video.evaluate((node: HTMLVideoElement) => {
        node.pause();
        node.currentTime = 2;
      });
      await page.waitForFunction(
        () =>
          Math.abs((document.querySelector('video')?.currentTime ?? 0) - 2) < 0.1 &&
          !document.querySelector('video')?.seeking,
      );
      await video.dispatchEvent('click');
      await video.press('ArrowRight');
      expect(await page.evaluate('window.advanceCount')).toBe(0);
      expect(await page.evaluate('window.keyCount')).toBe(0);
      await video.evaluate((node: HTMLVideoElement) => {
        node.currentTime = 0;
        return node.play();
      });
      await page.evaluate('window.renderVideo("playback",false)');
      await page.waitForFunction(() => document.querySelector('video')?.paused === true);
      const prepared = await page.evaluate(
        'window.prepareVideo().then(value=>({name:value.name,poster:value.poster.name,bytes:value.poster.base64.length}))',
      );
      expect(prepared).toMatchObject({ name: 'source.mp4', poster: 'source.mp4.poster.jpg' });
      expect((prepared as { bytes: number }).bytes).toBeGreaterThan(1000);
      await page.evaluate('window.renderVideo("poster")');
      expect(await video.count()).toBe(0);
    } finally {
      await page.close();
    }
  }, 30000);
});
