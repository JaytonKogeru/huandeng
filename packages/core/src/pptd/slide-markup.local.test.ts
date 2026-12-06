import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { readSessionDiscovery } from './client';
import { createPptdStaticServer } from './static-server';

it.runIf(process.env.HUANDENG_SLIDE_MARKUP === '1')(
  'draws a non-exporting markup with real mouse input and keeps it on only that slide',
  async () => {
    const root = process.cwd();
    const req = createRequire(path.join(root, 'packages/core/package.json'));
    const { chromium } = req('playwright');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hd-slide-markup-'));
    await fs.mkdir(path.join(dir, 'pages'));
    const entry = path.join(dir, 'deck.pptd');
    const a = path.join(dir, 'pages/a.page');
    const b = path.join(dir, 'pages/b.page');
    const title = {
      elementId: 'fixture-title',
      elementType: 'text',
      bounds: [30, 26, 440, 70],
      content: { text: 'Native first slide', fontSize: 33 },
    };
    const original = JSON.stringify({ elements: [title], notes: 'Original notes' });
    await fs.writeFile(
      entry,
      'title: Editorial drawings fixture\nsize: [960,540]\npages: [pages/a.page,pages/b.page]\n',
    );
    await fs.writeFile(a, original);
    await fs.writeFile(
      b,
      JSON.stringify({
        elements: [
          { ...title, elementId: 'other-title', content: { text: 'Native second slide' } },
        ],
      }),
    );
    process.env.HUANDENG_DECK = entry;
    process.env.HUANDENG_RUNTIME_DIR = path.join(dir, 'run');
    process.env.HUANDENG_READ_ONLY = '0';
    const server = await createPptdStaticServer({
      clientRoot: path.join(root, 'packages/core/dist/editor'),
      port: 0,
    });
    const browser = await chromium.launch({ headless: true });
    const evidence = path.join(root, '.verification/klecks-ui/markup-acceptance');
    await fs.mkdir(evidence, { recursive: true });
    try {
      const discovery = await readSessionDiscovery({ entry, url: server.url });
      const auth = () =>
        fetch(server.url + '/__pptd/auth/launch', {
          method: 'POST',
          headers: { 'x-huandeng-launcher': discovery.launcherToken },
        }).then((result) => result.json());
      const page = await browser.newPage({
        viewport: { width: 1280, height: 820 },
        locale: 'en-US',
        deviceScaleFactor: 1,
      });
      await page.addInitScript(() => {
        let copied = '';
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async (value: string) => {
              copied = value;
            },
            readText: async () => copied,
          },
        });
      });
      const show = async () => {
        const { ticket } = await auth();
        await page.goto(server.url + '/huandeng#huandeng-launch=' + encodeURIComponent(ticket));
        await page
          .locator('[data-hd-canvas-viewport]')
          .getByText('Native first slide')
          .first()
          .waitFor();
      };
      const toggleMarkup = async () => {
        await page.locator('[data-hd-agent-entry]').click();
        await page.locator('[data-hd-agent-connection] [data-hd-toggle-markup]').click();
      };
      const overlay = page.locator('[data-hd-markup-overlay]');
      await show();
      await page.locator('[data-hd-canvas-viewport] [data-hd-element-id="fixture-title"]').click();
      await toggleMarkup();
      await overlay.waitFor();
      const bounds = await overlay.boundingBox();
      if (!bounds) throw new Error('Markup not visible');
      const [x, y] = [bounds.x + bounds.width * 0.25, bounds.y + bounds.height * 0.23];
      await page.mouse.move(x - 40, y);
      await page.mouse.down();
      for (const [u, v] of [
        [x - 29, y - 29],
        [x, y - 42],
        [x + 39, y - 16],
        [x + 42, y + 15],
        [x + 13, y + 35],
        [x - 30, y + 23],
        [x - 40, y],
      ])
        await page.mouse.move(u, v, { steps: 4 });
      await page.mouse.up();
      const draftPath = overlay.locator('[data-markup-draft]');
      await draftPath.waitFor();
      for (const points of [
        [
          [x + 65, y],
          [x + 90, y],
          [x + 110, y + 4],
        ],
        [
          [x + 112, y - 14],
          [x + 129, y + 4],
          [x + 112, y + 22],
        ],
      ]) {
        expect(await overlay.boundingBox()).toEqual(bounds);
        await page.mouse.move(...(points[0] as [number, number]));
        await page.mouse.down();
        for (const [u, v] of points.slice(1)) await page.mouse.move(u, v, { steps: 5 });
        await page.mouse.up();
      }
      expect(await overlay.boundingBox()).toEqual(bounds);
      await expect
        .poll(async () => (await draftPath.getAttribute('d'))?.match(/M/g)?.length)
        .toBe(3);
      expect(await page.getByText('Attached to selected object').count()).toBe(0);
      await page.getByRole('button', { name: 'Attach to selected object' }).click();
      await page.getByText('Attached to selected object').waitFor();
      await page
        .getByRole('textbox', { name: 'Markup instruction' })
        .fill('Make only the circled heading teal');
      await page.getByRole('button', { name: 'Save markup' }).click();
      const mark = overlay.locator('[data-markup-id]');
      await mark.waitFor();
      await page.getByRole('button', { name: 'Copy drawing instruction' }).click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toContain('Make only the circled heading teal');
      expect(copied).toContain('"elementId": "fixture-title"');
      expect(copied).toContain('normalizedPoints');
      expect(copied).toContain('normalizedPaths');
      expect((await mark.getAttribute('d'))?.match(/M/g)).toHaveLength(3);
      expect(await mark.count()).toBe(1);
      expect(await fs.readFile(a, 'utf8')).toBe(original);
      await page.screenshot({ path: path.join(evidence, 'visible-mark.png') });
      await page.locator('[data-hd-thumbnail]').nth(1).click();
      await page
        .locator('[data-hd-canvas-viewport]')
        .getByText('Native second slide')
        .first()
        .waitFor();
      expect(await mark.count()).toBe(0);
      await page.locator('[data-hd-thumbnail]').first().click();
      await mark.waitFor();
      await show();
      await toggleMarkup();
      await mark.waitFor();
      await page.getByRole('button', { name: 'Resolve markup' }).click();
      await expect.poll(() => mark.getAttribute('data-resolved')).toBe('true');
      await toggleMarkup();
      expect(await overlay.count()).toBe(0);
      expect(await fs.readFile(a, 'utf8')).toBe(original);
      await page.screenshot({ path: path.join(evidence, 'native-view.png') });
    } finally {
      await browser.close();
      await server.close();
    }
  },
  60000,
);
