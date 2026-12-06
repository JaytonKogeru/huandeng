import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { type Browser, chromium } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../../', import.meta.url)).replace(/\\/g, '/');
let server: ViteDevServer, browser: Browser;
const id = '/export-race.jsx';
const fixture = `
import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ExportDialog} from '/src/app/components/pptd/export-dialog.tsx';
import '/src/app/styles.css';
const page={pageId:'one',shortCode:'ONE',metadata:{},data:{elements:[]}};
const snapshot={deckId:'d',entry:'deck.pptd',metadata:{},pages:[page],size:[960,540]};
window.exports=[];
function App(){
 const [known,setKnown]=useState(true),[tracks,setTracks]=useState(false);
 window.scope=(k,t)=>{setKnown(k);setTracks(t)};
 const backend={export:async(...args)=>{window.exports.push(args);return {reportUrl:'/report',warnings:[]}}};
 return <ExportDialog open onOpenChange={()=>{}} backend={backend} snapshot={known?snapshot:undefined} hasTracks={known&&tracks} blocked={!known} page={page} beforeExport={()=>new Promise(done=>{window.finish=(hasTracks)=>done({hasTracks})})} onReport={()=>{}} onBusyChange={()=>{}}/>;
}
createRoot(document.getElementById('root')).render(<App/>);
`;
beforeAll(async () => {
  server = await createServer({
    root,
    configFile: false,
    optimizeDeps: { entries: [] },
    resolve: { alias: { '@': root + 'src/app' } },
    server: { host: '127.0.0.1', port: 0 },
    plugins: [
      tailwindcss(),
      {
        name: 'export-race-fixture',
        resolveId(name) {
          return name === id ? root + 'export-race.jsx' : null;
        },
        load(name) {
          return name === root + 'export-race.jsx' ? fixture : null;
        },
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.url !== '/') return next();
            res.setHeader('Content-Type', 'text/html');
            res.end(
              '<html><body><div id="root"></div><script type="module" src="/export-race.jsx"></script></body></html>',
            );
          });
        },
      },
    ],
  });
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.HUANDENG_BROWSER });
}, 60000);
afterAll(async () => {
  await browser?.close();
  await server?.close();
});
it('keeps the output a person clicked when tracks arrive during preparation', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(server.resolvedUrls!.local[0]);
    const summary = page.locator('[data-hd-export-content-summary]');
    await summary.getByText('Source slides only (no tracks)').waitFor();
    const start = page.getByRole('button', { name: 'Start export' });
    await start.click();
    await page.evaluate(() => {
      const w = window as unknown as {
        scope: (k: boolean, t: boolean) => void;
        finish: (t: boolean) => void;
      };
      w.scope(true, true);
      w.finish(true);
    });
    await page.waitForFunction(
      () => (window as unknown as { exports: unknown[] }).exports.length === 1,
    );
    const exports = await page.evaluate(
      () => (window as unknown as { exports: unknown[][] }).exports,
    );
    expect(exports[0].at(-1)).toBe(false);
  } finally {
    await page.close();
  }
}, 45000);
it('blocks stale output and asks again if selected tracks disappear before submission', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(server.resolvedUrls!.local[0]);
    await page.locator('[data-hd-export-content-summary]').waitFor();
    await page.evaluate(() =>
      (window as unknown as { scope: (k: boolean, t: boolean) => void }).scope(false, false),
    );
    await page.getByText('Checking tracks…').waitFor();
    const start = page.getByRole('button', { name: 'Start export' });
    expect(await start.isDisabled()).toBe(true);
    await page.evaluate(() =>
      (window as unknown as { scope: (k: boolean, t: boolean) => void }).scope(true, true),
    );
    await page.locator('[data-hd-export-content]').waitFor();
    await start.click();
    await page.evaluate(() =>
      (window as unknown as { finish: (t: boolean) => void }).finish(false),
    );
    await page.getByRole('alert').filter({ hasText: 'Tracks changed.' }).waitFor();
    expect(
      await page.evaluate(() => (window as unknown as { exports: unknown[] }).exports.length),
    ).toBe(0);
  } finally {
    await page.close();
  }
}, 45000);
