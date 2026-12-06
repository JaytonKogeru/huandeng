import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const coreRoot = fileURLToPath(new URL('../../../', import.meta.url)).replace(/\\/g, '/');
const harnessId = `${coreRoot}editor-control-commit-harness.js`;
const harness = `
import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {useEditorControlCommit} from '/src/app/lib/use-editor-control-commit.ts';
const root = createRoot(document.getElementById('frame'));
let released = false, release;
const gate = new Promise(resolve => { release = () => { released = true; resolve(); }; });
function Gate({value}) { if (value === 'held' && !released) throw gate; return React.createElement('output', {id:'value'}, value); }
function App() {
 const [value, setValue] = useState('initial');
 const {commit} = useEditorControlCommit();
 window.control = {
  start: () => {
   setValue('held');
   window.acknowledged = false;
   window.completion = commit().then(() => {
    window.acknowledged = true;
    return document.getElementById('value')?.textContent;
   });
  },
  release,
  unmount: () => {
   const pending = commit().then(()=>'incorrect-success', error=>error.message);
   root.unmount();
   return pending;
  }
 };
 return React.createElement(Gate,{value});
}
root.render(React.createElement(App));
`;
let browser: Browser;
let server: ViteDevServer;
let baseUrl: string;
beforeAll(async () => {
  server = await createServer({
    root: coreRoot,
    configFile: false,
    cacheDir: `${coreRoot}node_modules/.vite-editor-control-commit`,
    optimizeDeps: { entries: [], include: ['react', 'react-dom/client'] },
    resolve: { dedupe: ['react', 'react-dom'] },
    server: { host: '127.0.0.1', port: 0 },
    plugins: [
      {
        name: 'editor-control-commit-test',
        resolveId: (id) => (id === '/editor-control-commit-harness.js' ? harnessId : undefined),
        load: (id) => (id === harnessId ? harness : undefined),
        configureServer(vite) {
          vite.middlewares.use((request, response, next) => {
            if (request.url !== '/') return next();
            response.setHeader('Content-Type', 'text/html');
            response.end(
              '<!doctype html><html><body><div id="frame"></div><script type="module" src="/editor-control-commit-harness.js"></script></body></html>',
            );
          });
        },
      },
    ],
  });
  await server.listen();
  baseUrl = server.resolvedUrls?.local[0] ?? '';
  browser = await chromium.launch({ headless: true });
}, 30000);
afterAll(async () => {
  await browser?.close();
  await server?.close();
});

type Harness = {
  control: { start(): void; release(): void; unmount(): Promise<string> };
  acknowledged: boolean;
  completion: Promise<string>;
};
describe('Editor receipts after a real React commit', () => {
  it('keeps a receipt pending while the requested render is suspended', async () => {
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl);
      await page.locator('#value').waitFor();
      await page.evaluate(() => (window as unknown as Harness).control.start());
      expect(await page.locator('#value').textContent()).toBe('initial');
      expect(await page.evaluate(() => (window as unknown as Harness).acknowledged)).toBe(false);
      await page.evaluate(() => (window as unknown as Harness).control.release());
      expect(await page.evaluate(() => (window as unknown as Harness).completion)).toBe('held');
      expect(await page.locator('#value').textContent()).toBe('held');
    } finally {
      await page.close();
    }
  });

  it('rejects a pending receipt when the Editor unmounts', async () => {
    const page = await browser.newPage();
    try {
      await page.goto(baseUrl);
      await page.locator('#value').waitFor();
      expect(await page.evaluate(() => (window as unknown as Harness).control.unmount())).toContain(
        'closed before committing',
      );
    } finally {
      await page.close();
    }
  });
});
