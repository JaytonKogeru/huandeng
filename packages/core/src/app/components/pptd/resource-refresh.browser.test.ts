import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

type RefreshTestWindow = Window & {
  savedSlide?: Element | null;
  fixtureMounts?: number;
  refreshError?: string | null;
};

const coreRoot = fileURLToPath(new URL('../../../../', import.meta.url)).replace(/\\/g, '/');
const harnessId = `${coreRoot}resource-refresh-harness.js`;
const harness = [
  "import React from 'react';",
  "import { createRoot } from 'react-dom/client';",
  "import { PptdPageRenderer } from '/src/app/components/pptd/renderer.tsx';",
  "import { prepareResources, refreshProjectResources, resourceUrl } from '/src/app/lib/pptd-session.ts';",
  "window.__HUANDENG_EXPORT_AUTH__ = {token:'fixture-only', epoch:'fixture', role:'ui', expiresAt:Number.MAX_SAFE_INTEGER};",
  "const slide = {pageId:'refresh-page', path:'fixture.page', state:'active', pageRevision:'sha256:page', renderRevision:'sha256:render', metadata:{path:'fixture.page',state:'active'},assetRevisions:{'media/figure.png':'sha256:'+'a'.repeat(64)},data:{background:{type:'image',src:'media/figure.png'}, elements:[{elementId:'figure',elementType:'image',src:'media/figure.png',bounds:[30,30,150,120]}]}};",
  "await prepareResources('/__pptd', slide);",
  "window.resourceRollback = async () => {const path='media/rollback.png'; const select=revision=>prepareResources('/__pptd',{assetRevisions:{[path]:revision}});const h1='sha256:'+'1'.repeat(64),h2='sha256:'+'2'.repeat(64);const url=()=>new URL(resourceUrl('/__pptd/asset?path='+encodeURIComponent(path)),location.origin).searchParams.get('ticket');await select(h1);const first=url();await select(h2);const second=url();await select(h1);const rollback=url();await refreshProjectResources('/__pptd');return {first,second,rollback,refreshed:url()};};",
  "function Fixture(){ const [draft,setDraft] = React.useState('Unsaved note'); React.useEffect(()=>{window.fixtureMounts=(window.fixtureMounts||0)+1;},[]); return React.createElement(React.Fragment,null,React.createElement('textarea',{id:'draft',value:draft,onChange:e=>setDraft(e.target.value)}),React.createElement('div',{id:'zoom',style:{transform:'scale(0.75)',transformOrigin:'top left'}},React.createElement(PptdPageRenderer,{page:slide,size:[480,270]}))); }",
  "createRoot(document.querySelector('#app')).render(React.createElement(Fixture));",
  "document.querySelector('#refresh').onclick=async()=>{window.refreshError=null;try{await refreshProjectResources('/__pptd');}catch(error){window.refreshError=error.message;}};",
].join('\n');

let server: ViteDevServer;
let browser: Browser;
let baseUrl: string;
let imageUnavailable = true;
let authorizationUnavailable = false;
const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jY9sAAAAASUVORK5CYII=',
  'base64',
);

beforeAll(async () => {
  server = await createServer({
    root: coreRoot,
    configFile: false,
    cacheDir: coreRoot + 'node_modules/.vite-resource-refresh',
    optimizeDeps: { entries: [] },
    resolve: { alias: { '@': `${coreRoot}src/app` } },
    server: { host: '127.0.0.1', port: 0 },
    plugins: [
      {
        name: 'resource-refresh-regression',
        resolveId: (id) => (id === '/resource-refresh-harness.js' ? harnessId : undefined),
        load: (id) => (id === harnessId ? harness : undefined),
        configureServer(vite) {
          vite.middlewares.use(async (req, res, next) => {
            const url = new URL(req.url ?? '/', 'http://127.0.0.1');
            if (url.pathname === '/') {
              res.setHeader('Content-Type', 'text/html');
              res.end(
                '<!doctype html><html><body><button id="refresh">Refresh view</button><div id="app"></div><script type="module" src="/resource-refresh-harness.js"></script></body></html>',
              );
            } else if (url.pathname === '/__pptd/auth/resources') {
              if (authorizationUnavailable) {
                res.statusCode = 503;
                res.end('Unavailable');
                return;
              }
              let body = '';
              for await (const chunk of req) body += String(chunk);
              const requests = JSON.parse(body).resources;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify(
                  requests.map((request: object) => ({
                    ...request,
                    ticket:
                      'path' in request &&
                      request.path === 'media/rollback.png' &&
                      'revision' in request
                        ? 'ticket-' + request.revision
                        : 'same-cached-ticket',
                    expiresAt: Date.now() + 900000,
                  })),
                ),
              );
            } else if (url.pathname === '/__pptd/asset') {
              if (imageUnavailable || url.searchParams.get('ticket') !== 'same-cached-ticket') {
                res.statusCode = 403;
                res.setHeader('Cache-Control', 'no-store');
                res.end('Unavailable');
              } else {
                res.setHeader('Content-Type', 'image/png');
                res.end(image);
              }
            } else next();
          });
        },
      },
    ],
  });
  await server.listen();
  baseUrl = server.resolvedUrls?.local[0] ?? '';
  browser = await chromium.launch({ headless: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

describe('rendered resource refresh', () => {
  it('restores the cached revision and preserves that selection during refresh', async () => {
    authorizationUnavailable = false;
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl);
      await page.waitForFunction(
        () =>
          typeof (window as unknown as { resourceRollback?: unknown }).resourceRollback ===
          'function',
      );
      const result = await page.evaluate(() =>
        (
          window as unknown as { resourceRollback: () => Promise<Record<string, string>> }
        ).resourceRollback(),
      );
      expect(result.first).toBe('ticket-sha256:' + '1'.repeat(64));
      expect(result.second).toBe('ticket-sha256:' + '2'.repeat(64));
      expect(result.rollback).toBe(result.first);
      expect(result.refreshed).toBe(result.first);
    } finally {
      await page.close();
    }
  }, 30_000);
  it('recovers failed foreground/background images without remounting the slide or losing drafts and zoom', async () => {
    imageUnavailable = true;
    authorizationUnavailable = false;
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl);
      await expect.poll(() => page.locator('[data-pptd-page] img').count()).toBe(0);
      await expect
        .poll(() => page.locator('[data-pptd-page]').innerText())
        .toContain('media/figure.png');
      await page.locator('#draft').fill('Keep this unsaved draft');
      await page.evaluate(() => {
        (window as RefreshTestWindow).savedSlide = document.querySelector('[data-pptd-page]');
      });
      imageUnavailable = false;
      await page.locator('#refresh').click();
      await expect.poll(() => page.locator('[data-pptd-page] img').count()).toBe(2);
      expect(
        await page
          .locator('[data-pptd-page] img')
          .evaluateAll((images) =>
            images.every((image) => (image as HTMLImageElement).naturalWidth > 0),
          ),
      ).toBe(true);
      expect(await page.locator('#draft').inputValue()).toBe('Keep this unsaved draft');
      expect(
        await page.locator('#zoom').evaluate((element) => (element as HTMLElement).style.transform),
      ).toBe('scale(0.75)');
      expect(await page.evaluate(() => (window as RefreshTestWindow).fixtureMounts)).toBe(1);
      expect(
        await page.evaluate(
          () =>
            (window as RefreshTestWindow).savedSlide === document.querySelector('[data-pptd-page]'),
        ),
      ).toBe(true);
      expect(await page.locator('[data-pptd-page] img').first().getAttribute('src')).toContain(
        'refresh=1',
      );
    } finally {
      await page.close();
    }
  }, 30_000);
  it('keeps a failed refresh retryable and does not disguise an unavailable image', async () => {
    imageUnavailable = true;
    authorizationUnavailable = false;
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl);
      await expect
        .poll(() => page.locator('[data-pptd-page]').innerText())
        .toContain('media/figure.png');
      authorizationUnavailable = true;
      await page.locator('#refresh').click();
      await expect
        .poll(() => page.evaluate(() => (window as RefreshTestWindow).refreshError))
        .toContain('authorize');
      expect(await page.locator('[data-pptd-page] img').count()).toBe(0);
      authorizationUnavailable = false;
      await page.locator('#refresh').click();
      await expect
        .poll(() => page.evaluate(() => (window as RefreshTestWindow).refreshError))
        .toBeNull();
      await expect.poll(() => page.locator('[data-pptd-page] img').count()).toBe(0);
      imageUnavailable = false;
      await page.locator('#refresh').click();
      await expect.poll(() => page.locator('[data-pptd-page] img').count()).toBe(2);
    } finally {
      await page.close();
    }
  }, 30_000);
});
