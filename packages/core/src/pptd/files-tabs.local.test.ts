// @ts-nocheck - opt-in synthetic local Editor proof

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { expect, it } from 'vitest';
import { readSessionDiscovery } from './client';
import { createPptdStaticServer } from './static-server';

it.runIf(process.env.HUANDENG_FILES_TABS === '1')(
  'trees are folded, one preview is replaceable and pages still open as native Slides',
  async () => {
    const root = process.cwd(),
      dir = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-files-'));
    const entry = path.join(dir, 'deck.pptd');
    const put = async (name, content) => {
      const file = path.join(dir, name);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, content);
    };
    const slide = (text) =>
      JSON.stringify({
        elements: [
          {
            elementId: 'title',
            elementType: 'text',
            bounds: [70, 40, 620, 100],
            content: { text, fontSize: 34 },
          },
        ],
      });
    const files = {
      'deck.pptd':
        'title: File tabs proof\nsize: [960,540]\npages: [pages/first.page,pages/second.page]\n',
      'pages/first.page': slide('First native slide'),
      'pages/second.page': slide('Second native slide'),
      'media/icons/shape.svg':
        '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle fill="#28A88D" cx="50" cy="50" r="40"/></svg>',
      'sources/alpha.json': '{"Role":"ordinary file Alpha"}',
      'sources/beta.json': '{"Role":"ordinary file Beta"}',
    };
    await Promise.all(Object.entries(files).map(([name, text]) => put(name, text)));
    process.env.HUANDENG_DECK = entry;
    process.env.HUANDENG_RUNTIME_DIR = path.join(dir, '.runtime');
    process.env.HUANDENG_READ_ONLY = '0';
    const server = await createPptdStaticServer({
      clientRoot: path.join(root, 'packages/core/dist/editor'),
      port: 0,
    });
    const browser = await chromium.launch({ headless: true });
    try {
      const discovery = await readSessionDiscovery({ entry, url: server.url });
      const auth = await fetch(server.url + '/__pptd/auth/launch', {
        method: 'POST',
        headers: { 'x-huandeng-launcher': discovery.launcherToken },
      });
      const { ticket } = await auth.json();
      const page = await browser.newPage({
        viewport: { width: 1320, height: 850 },
        locale: 'en-US',
      });
      await page.goto(server.url + '/huandeng#huandeng-launch=' + encodeURIComponent(ticket));
      const nav = page.locator('.hd-navigation-tabs > button');
      const named = page.getByRole('button', { name: 'Files', exact: true });
      if (await named.count()) await named.click();
      else await nav.nth(3).click();
      const tree = page.locator('[data-hd-project-tree]');
      const file = (name) => tree.locator('[data-hd-project-file="' + name + '"]');
      const tab = (name) => page.locator('[data-hd-document-tab="' + name + '"]');
      const pane = (name) => page.locator('[data-hd-file-preview="' + name + '"]');
      const folders = tree.locator('[data-hd-project-directory]');
      await folders.first().waitFor();
      expect(await folders.count()).toBeGreaterThan(3);
      expect(await folders.evaluateAll((items) => items.every((e) => !e.open))).toBe(true);
      expect(await file('media/icons/shape.svg').isVisible()).toBe(false);
      await tree.getByRole('button', { name: 'Expand all', exact: true }).click();
      expect(await folders.evaluateAll((items) => items.every((e) => e.open))).toBe(true);
      await file('sources/alpha.json').click();
      await pane('sources/alpha.json')
        .getByText('ordinary file Alpha', { exact: false })
        .first()
        .waitFor();
      expect(await tab('sources/alpha.json').getAttribute('data-hd-temporary')).toBe('true');
      await file('media/icons/shape.svg').click();
      await pane('media/icons/shape.svg').getByText('<svg', { exact: false }).first().waitFor();
      expect(await tab('sources/alpha.json').count()).toBe(0);
      expect(await tab('media/icons/shape.svg').getAttribute('data-hd-temporary')).toBe('true');
      await page.getByRole('button', { name: 'Pin shape.svg' }).click();
      expect(await tab('media/icons/shape.svg').getAttribute('data-hd-temporary')).toBeNull();
      await file('sources/alpha.json').dblclick();
      expect(await tab('sources/alpha.json').getAttribute('data-hd-temporary')).toBeNull();
      await file('sources/beta.json').click();
      expect(await tab('sources/beta.json').getAttribute('data-hd-temporary')).toBe('true');
      await file('media/icons/shape.svg').click();
      expect(await tab('media/icons/shape.svg').getAttribute('aria-selected')).toBe('true');
      expect(await tab('media/icons/shape.svg').count()).toBe(1);
      expect(await tab('sources/beta.json').getAttribute('data-hd-temporary')).toBe('true');
      const evidence = path.join(root, '.verification/files-tabs');
      await page.screenshot({ path: path.join(evidence, 'files-pinned-and-preview.png') });
      await tree.getByRole('button', { name: 'Collapse all', exact: true }).click();
      expect(await folders.evaluateAll((items) => items.every((e) => !e.open))).toBe(true);
      await tree.locator('[data-hd-project-directory="pages"] > summary').click();
      await file('pages/second.page').click();
      await page
        .locator('[data-hd-slide-document]')
        .getByText('Second native slide')
        .first()
        .waitFor();
      expect(await tab('slides').getAttribute('aria-selected')).toBe('true');
      expect(await tab('pages/second.page').count()).toBe(0);
      expect(await tab('media/icons/shape.svg').count()).toBe(1);
      for (const [name, text] of Object.entries(files))
        expect(await fs.readFile(path.join(dir, name), 'utf8')).toBe(text);
      await page.screenshot({ path: path.join(evidence, 'file-opens-native-slide.png') });
      await fs.writeFile(
        path.join(evidence, 'proof.json'),
        JSON.stringify(
          {
            defaultsFolded: true,
            bulkExpansion: true,
            oneTemporary: true,
            doubleClickPins: true,
            explicitPin: true,
            pinnedReused: true,
            pageRoutesToSlide: true,
            allSourceBytesUnchanged: true,
          },
          null,
          2,
        ),
      );
    } finally {
      await browser.close();
      await server.close();
    }
  },
  55000,
);
