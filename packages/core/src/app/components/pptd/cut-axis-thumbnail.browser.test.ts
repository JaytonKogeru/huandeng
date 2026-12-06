import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';

const coreRoot = fileURLToPath(new URL('../../../../', import.meta.url)).replace(/\\/g, '/');
const harnessId = '/cut-axis-thumbnail-harness.js';
const harness = `
import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CutAxisThumbnail, useCutAxisVisibility } from '/src/app/components/pptd/cut-axis-thumbnail.tsx';

const projectPages = Array.from({length: 48}, (_, i) => ({
  pageId: i < 2 ? 'repeated-page' : 'page-' + i,
  occurrenceId: 'occurrence-' + i,
  metadata: {}, renderRevision: 'render-fixture',
  data: {elements: [{
    elementId: 'caption', elementType: 'text', bounds: [20,20,300,60],
    content: {text: 'Real snapshot ' + i, fontSize: 24}
  }, ...(i === 0 ? [{elementId: 'image', elementType: 'image', src: 'media/local.png', bounds: [20,120,200,150]}] : [])]}
}));
function Fixture() {
  const viewport = useRef(null);
  const [pages, setPages] = useState(projectPages);
  const visible = useCutAxisVisibility(viewport, pages);
  return <>
    <button id="reorder" onClick={() => setPages([...pages].reverse())}>Reverse</button>
    <div id="axis" ref={viewport}>
      {pages.map(page => <button key={page.occurrenceId} data-hd-cut-occurrence={page.occurrenceId}
        aria-label={page.occurrenceId} onClick={e => document.body.dataset.clicked = e.currentTarget.dataset.hdCutOccurrence}>
        {visible.has(page.occurrenceId) ? <CutAxisThumbnail page={page} size={[960,540]} theme={{}} /> : null}
      </button>)}
    </div>
  </>;
}
createRoot(document.querySelector('#app')).render(<Fixture />);
`;

let server: ViteDevServer;
let browser: Browser;

beforeAll(async () => {
  server = await createServer({
    root: coreRoot,
    configFile: false,
    optimizeDeps: { entries: [] },
    resolve: { alias: { '@': `${coreRoot}src/app` } },
    server: { host: '127.0.0.1', port: 0 },
    plugins: [
      {
        name: 'cut-axis-thumbnail-test',
        resolveId: (id) => (id === harnessId ? `${coreRoot}cut-axis-thumbnail-harness.jsx` : null),
        load: (id) => (id === `${coreRoot}cut-axis-thumbnail-harness.jsx` ? harness : null),
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.url !== '/') return next();
            res.setHeader('Content-Type', 'text/html');
            res.end(`<!doctype html><html><head><style>
              #axis {display:flex; gap: 8px; width: 400px; overflow: auto;}
              #axis > button {flex:0 0 144px; height:81px; padding:0; border:0;}
              .relative {position:relative;}.w-full {width:100%;}.h-full {height:100%;}
              .overflow-hidden {overflow:hidden;}
            </style></head><body><div id="app"></div><script type="module" src="${harnessId}"></script></body></html>`);
          });
        },
      },
    ],
  });
  await server.listen();
  browser = await chromium.launch({ headless: true, executablePath: process.env.HUANDENG_BROWSER });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

it('bounds real, inert previews to the horizontal viewport even after scrolling and reordering', async () => {
  const page = await browser.newPage();
  try {
    await page.route('**/__pptd/asset-preview?*', (route) =>
      route.fulfill({
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2eQAAAAASUVORK5CYII=',
          'base64',
        ),
      }),
    );
    await page.goto(server.resolvedUrls?.local[0] ?? '');
    const cards = page.locator('[data-hd-cut-occurrence]');
    const previews = page.locator('[data-hd-cut-thumbnail]');
    const preview = (index: number) =>
      page.locator(`[data-hd-cut-thumbnail="occurrence-${index}"]`);
    await expect.poll(() => preview(1).count(), { timeout: 15_000 }).toBe(1);
    expect(await cards.count()).toBe(48);
    expect(await previews.count()).toBeLessThan(10);
    expect(await preview(0).textContent()).toContain('Real snapshot 0');
    expect(await preview(1).textContent()).toContain('Real snapshot 1');
    expect(await preview(0).getAttribute('inert')).not.toBeNull();
    expect(await preview(0).locator('[data-osd-freeze-motion]').count()).toBe(1);
    const image = preview(0).locator('img');
    expect(await image.getAttribute('src')).toContain(
      '/__pptd/asset-preview?path=media%2Flocal.png&size=320',
    );
    expect(
      await image.evaluate((node: HTMLImageElement) => node.decode().then(() => node.naturalWidth)),
    ).toBe(1);
    await cards.first().click();
    expect(await page.locator('body').getAttribute('data-clicked')).toBe('occurrence-0');

    const axis = page.locator('#axis');
    await axis.evaluate((node) => {
      node.scrollLeft = node.scrollWidth;
    });
    await expect.poll(() => preview(47).count()).toBe(1);
    await expect.poll(() => preview(0).count()).toBe(0);
    expect(await previews.count()).toBeLessThan(10);
    await page.locator('#reorder').click();
    await axis.evaluate((node) => {
      node.scrollLeft = 0;
    });
    await expect.poll(() => preview(47).count()).toBe(1);
    await expect.poll(() => preview(0).count()).toBe(0);
  } finally {
    await page.close();
  }
}, 45_000);
