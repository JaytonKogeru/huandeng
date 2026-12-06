import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { type Browser, chromium } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';

const coreRoot = fileURLToPath(new URL('../../../../', import.meta.url)).replace(/\\/g, '/');
const bridge = readFileSync(new URL('../../../../paint/paint-frame.js', import.meta.url), 'utf8');
const harness = `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import '/src/app/styles.css';
import {PaintWorkspace} from '/src/app/components/pptd/paint-workspace.tsx';
import {PptdClientError} from '/src/app/lib/pptd-backend.ts';
const mode=new URLSearchParams(location.search).get('mode');
const rev='sha256:'+'a'.repeat(64);
const session={deckId:'deck',pageId:'page',pageRevision:rev,reference:new ArrayBuffer(1),size:[960,540],artwork:null};
window.writes=[];window.closeCount=0;
function Fixture(){
 const [open,setOpen]=useState(true);
 return open?<PaintWorkspace session={session} onClose={()=>{window.closeCount++;setOpen(false)}}
 onSave={async(_session,target,_png,psd,id)=>{
  window.writes.push({id,target,bytes:[...new Uint8Array(psd)]});
  if(window.writes.length===1){
   if(mode==='rejected')throw new PptdClientError('REVISION_CONFLICT','Slide changed',409);
   throw Error('Lost response');
  }
  if(mode==='unknown-rejected')throw new PptdClientError('REVISION_CONFLICT','Later conflict',409);
  return {pageRevision:'sha256:'+'b'.repeat(64),elementId:'paint-'+window.writes[0].id};
 }}/>:<p>Closed painting</p>;
}
createRoot(document.querySelector('#app')).render(<Fixture/>);
`;
const fakeKlecks = `
window.clean=[];window.failed=0;
window.createImageBitmap=async()=>({width:960,height:540,close(){}});
window.Klecks=class{
 constructor(options){
  this.options=options;this.generation=1;
  window.edit=()=>{this.generation++;options.onPaintDirtyChange(true)};
  window.submit=async()=>{
   const submitted=this.generation;
   await options.onSubmit(()=>{window.clean.push(submitted);options.onPaintDirtyChange(this.generation!==submitted)},()=>window.failed++);
  };
 }
 openProject(){window.paintReady=true;this.options.onPaintDirtyChange(false)}
 readPSD(){return {width:960,height:540,layers:[{}]}}
 getPNG(){return new Blob([new Uint8Array([this.generation])])}
 getPSD(){return new Blob([new Uint8Array([this.generation,1])])}
};
`;

let server: ViteDevServer;
let browser: Browser;
let base: string;
beforeAll(async () => {
  server = await createServer({
    root: coreRoot,
    configFile: false,
    cacheDir: coreRoot + '.verification/vite-paint-recovery-stable',
    optimizeDeps: {
      entries: [],
      noDiscovery: true,
      include: [
        'react',
        'react-dom/client',
        'react/jsx-dev-runtime',
        '@base-ui/react/button',
        '@base-ui/react/toolbar',
        'class-variance-authority',
        'clsx',
        'tailwind-merge',
      ],
    },
    resolve: { alias: { '@': coreRoot + 'src/app' }, dedupe: ['react', 'react-dom'] },
    server: {
      host: '127.0.0.1',
      port: 0,
      fs: {
        allow: [resolve(coreRoot, '../..'), realpathSync(resolve(coreRoot, '../../node_modules'))],
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: 'paint-recovery-test',
        resolveId: (id) => (id === '/recovery.jsx' ? coreRoot + 'recovery.jsx' : null),
        load: (id) => (id === coreRoot + 'recovery.jsx' ? harness : null),
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.url === '/paint/') {
              res.setHeader('Content-Type', 'text/html');
              res.end(
                '<!doctype html><body><div id="paint-status" hidden></div><script>' +
                  fakeKlecks +
                  '</script><script>' +
                  bridge +
                  '</script></body>',
              );
              return;
            }
            if (req.url?.split('?')[0] !== '/') return next();
            res.setHeader('Content-Type', 'text/html');
            res.end(
              '<!doctype html><html lang="en"><body><div id="app" style="display:flex;width:960px;height:700px"></div><script type="module" src="/recovery.jsx"></script></body></html>',
            );
          });
        },
      },
    ],
  });
  await server.listen();
  base = server.resolvedUrls?.local[0] ?? '';
  browser = await chromium.launch({ headless: true });
}, 30000);
afterAll(async () => {
  await browser?.close();
  await server?.close();
});

async function open(mode: string) {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.stack ?? error.message));
  page.on('requestfailed', (request) =>
    errors.push(request.url() + ': ' + request.failure()?.errorText),
  );
  await page.addInitScript(() => localStorage.setItem('huandeng:ui-locale', 'en'));
  await page.goto(base + '?mode=' + mode);
  await page.locator('iframe').waitFor();
  const frame = page.frames().find((item) => item.url().endsWith('/paint/'));
  if (!frame) throw Error('Missing frame: ' + errors.join('\n'));
  await frame.waitForFunction('window.paintReady===true');
  await expect
    .poll(() => page.getByRole('button', { name: 'Download PSD draft' }).isEnabled())
    .toBe(true);
  return { page, frame, errors };
}

const recoveryPSD = () => {
  const bytes = Buffer.alloc(48);
  bytes.writeUInt32BE(0x38425053, 0);
  bytes.writeUInt16BE(1, 4);
  bytes.writeUInt16BE(3, 12);
  bytes.writeUInt32BE(540, 14);
  bytes.writeUInt32BE(960, 18);
  bytes.writeUInt16BE(8, 22);
  bytes.writeUInt16BE(3, 24);
  return bytes;
};

it('releases a rejected attempt for PSD recovery and downloads newer artwork without saving it', async () => {
  const { page, frame, errors } = await open('rejected');
  try {
    await frame.evaluate('window.submit()');
    await expect.poll(() => page.getByRole('alert').textContent()).toContain('Save was rejected');
    await frame.evaluate('window.edit()');
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PSD draft' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('HUANDENG-painting-draft.psd');
    const draftPath = await download.path();
    if (!draftPath) throw Error('Draft download is missing.');
    expect([...readFileSync(draftPath)]).toEqual([2, 1]);
    expect(await frame.evaluate('window.clean')).toEqual([]);
    await expect
      .poll(() => page.getByRole('button', { name: 'Open PSD draft' }).isEnabled())
      .toBe(true);
    await page.locator('input[type=file]').setInputFiles({
      name: 'draft.psd',
      mimeType: 'image/vnd.adobe.photoshop',
      buffer: recoveryPSD(),
    });
    await page.getByRole('button', { name: 'Replace and open' }).click();
    await expect.poll(() => frame.isDetached()).toBe(true);
    await expect
      .poll(() => page.getByRole('status').textContent())
      .toBe('Unsaved painting changes');
    expect(await page.evaluate('window.writes.length')).toBe(1);
    expect(await page.evaluate('window.writes[0].target.pageRevision')).toBe(
      'sha256:' + 'a'.repeat(64),
    );
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}, 30000);

it('exports B while the A retry retains its exact identity and only A becomes acknowledged', async () => {
  const { page, frame, errors } = await open('unknown');
  try {
    await frame.evaluate('window.submit()');
    await expect
      .poll(() => page.getByRole('status').textContent())
      .toBe('Previous save is unconfirmed');
    expect(await page.getByRole('button', { name: 'Open PSD draft' }).isDisabled()).toBe(true);
    await frame.evaluate('window.edit()');
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download PSD draft' }).click();
    const draftPath = await (await downloadPromise).path();
    if (!draftPath) throw Error('Draft download is missing.');
    expect([...readFileSync(draftPath)]).toEqual([2, 1]);
    await page.getByRole('button', { name: 'Retry previous save' }).click();
    await expect.poll(() => frame.evaluate('window.clean')).toEqual([1]);
    const writes =
      await page.evaluate<{ id: string; target: unknown; bytes: number[] }[]>('window.writes');
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    await expect
      .poll(() => page.getByRole('status').textContent())
      .toBe('Unsaved painting changes');
    await frame.evaluate('window.submit()');
    await expect.poll(() => frame.evaluate('window.clean')).toEqual([1, 2]);
    const latest = await page.evaluate<{
      id: string;
      target: { pageRevision: string };
      bytes: number[];
    }>('window.writes[2]');
    expect(latest.id).not.toBe(writes[0].id);
    expect(latest.bytes).toEqual([2, 1]);
    expect(latest.target.pageRevision).toBe('sha256:' + 'b'.repeat(64));
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}, 30000);

it('keeps an earlier unknown attempt unresolved after a later rejection and requires explicit exit', async () => {
  const { page, frame, errors } = await open('unknown-rejected');
  try {
    await frame.evaluate('window.submit()');
    await page.getByRole('button', { name: 'Retry previous save' }).waitFor();
    await page.getByRole('button', { name: 'Retry previous save' }).click();
    await expect.poll(() => page.evaluate('window.writes.length')).toBe(2);
    await expect
      .poll(() => page.getByRole('status').textContent())
      .toBe('Previous save is unconfirmed');
    expect(await page.getByRole('button', { name: 'Open PSD draft' }).isDisabled()).toBe(true);
    expect(await frame.evaluate('window.clean')).toEqual([]);
    await page.getByRole('button', { name: 'Edit objects' }).click();
    expect(await page.evaluate('window.closeCount')).toBe(0);
    expect(await page.getByText(/previous save may already be on the slide/).isVisible()).toBe(
      true,
    );
    await page.getByRole('button', { name: 'Discard and return' }).click();
    await expect.poll(() => page.evaluate('window.closeCount')).toBe(1);
    expect(errors).toEqual([]);
  } finally {
    await page.close();
  }
}, 30000);
