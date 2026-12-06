import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { connectClient, readSessionDiscovery } from './client';
import { createPptdStaticServer } from './static-server';

it.runIf(process.env.HUANDENG_TABLET_GUI === '1')(
  'Editor toolbar controls confined pairing on an exact saved slide',
  async () => {
    const root = process.cwd(),
      demo = await fs.mkdtemp(path.join(os.tmpdir(), 'hd-tablet-gui-'));
    const evidence = path.join(root, '.verification/android-sync/tablet-gui');
    const entry = path.join(demo, 'deck.pptd'),
      sibling = path.join(demo, 'pages/two.page');
    await fs.mkdir(evidence, { recursive: true });
    await fs.mkdir(path.dirname(sibling), { recursive: true });
    await fs.writeFile(
      entry,
      `title: Tablet GUI synthetic
size: [960,540]
pages: [pages/one.page,pages/two.page]
`,
    );
    const page = (text: string) =>
      JSON.stringify({
        elements: [
          {
            elementId: 'title',
            elementType: 'text',
            bounds: [80, 80, 500, 75],
            content: { text, fontSize: 36 },
          },
        ],
      });
    const native = page('Real native tablet target'),
      other = page('Untouched sibling');
    await fs.writeFile(path.join(demo, 'pages/one.page'), native);
    await fs.writeFile(sibling, other);
    process.env.HUANDENG_DECK = entry;
    process.env.HUANDENG_RUNTIME_DIR = path.join(demo, 'run');
    process.env.HUANDENG_READ_ONLY = '0';
    process.env.HUANDENG_DESKTOP_HOST = '1';
    const web = await createPptdStaticServer({
      clientRoot: path.join(root, 'packages/core/dist/editor'),
      port: 0,
    });
    const discovery = await readSessionDiscovery({ entry, url: web.url });
    const client = await connectClient({ entry, url: web.url });
    const snapshot = await client.session();
    await expect(client.request('/companion/status')).rejects.toMatchObject({
      code: 'UI_APPROVAL_REQUIRED',
    });
    const req = createRequire(path.join(root, 'packages/core/package.json'));
    const { chromium } = req('playwright');
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    let origin = '';
    const startPage = async (desktop: boolean) => {
      const p = await browser.newPage({ viewport: { width: 1360, height: 860 }, locale: 'en-US' });
      p.setDefaultTimeout(8000);
      p.on('pageerror', (e: Error) => console.log('PAGEERROR', e.message));
      p.on('console', (m: { type: () => string; text: () => string }) => {
        if (m.type() === 'error') console.log('CONSOLE', m.text());
      });
      if (desktop)
        await p.addInitScript(() => {
          Object.defineProperty(window, 'huandengDesktop', {
            value: {
              platform: 'win32',
              onBeforeLeave: () => () => {},
              onContextChanged: () => () => {},
              getContext: async () => ({
                entryPath: null,
                readOnly: false,
                serviceUrl: location.origin,
              }),
            },
            configurable: false,
          });
        });
      const launch = await fetch(web.url + '/__pptd/auth/launch', {
        method: 'POST',
        headers: { 'x-huandeng-launcher': discovery.launcherToken },
      });
      const { ticket } = await launch.json();
      expect(
        (
          await fetch(web.url + '/__pptd/companion/status', {
            headers: { origin: 'https://invalid.example' },
          })
        ).ok,
      ).toBe(false);
      await p.goto(web.url + '/huandeng#huandeng-launch=' + encodeURIComponent(ticket));
      await p.getByText('Real native tablet target').first().waitFor();
      return p;
    };
    try {
      const ordinary = await startPage(false);
      expect(await ordinary.locator('[data-hd-open-tablet-companion]').count()).toBe(0);
      await ordinary.close();
      const p = await startPage(true);
      const btn = p.locator('[data-hd-open-tablet-companion]'),
        dialog = p.locator('[data-hd-tablet-dialog]');
      await btn.click();
      await dialog.getByRole('button', { name: 'Start tablet pairing' }).waitFor();
      expect(await dialog.getByText('Local test address').count()).toBe(0);
      await p.screenshot({ path: path.join(evidence, 'before.png'), animations: 'disabled' });
      await dialog.getByRole('button', { name: 'Start tablet pairing' }).click();
      const field = dialog.getByRole('textbox', { name: 'One-time pairing code' });
      await field.waitFor();
      const code = await field.inputValue();
      origin = await dialog.locator('output').textContent();
      expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:/);
      expect((await fetch(origin + '/scope.json')).status).toBe(401);
      const pair = await fetch(origin + '/pair', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      expect(pair.status).toBe(200);
      const { sessionToken } = await pair.json();
      const result = await (
        await fetch(origin + '/scope.json', {
          headers: { authorization: 'Bearer ' + sessionToken },
        })
      ).json();
      expect(result).toMatchObject({
        deckId: snapshot.deckId,
        pageId: snapshot.pages[0].pageId,
        pageRevision: snapshot.pages[0].pageRevision,
        renderRevision: snapshot.pages[0].renderRevision,
      });
      await dialog.getByText('Paired devices: 1').waitFor();
      await p.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      expect(
        (
          await fetch(origin + '/scope.json', {
            headers: { authorization: 'Bearer ' + sessionToken },
          })
        ).status,
      ).toBe(200);
      await p.getByText('Untouched sibling').first().click();
      await btn.click();
      const newCode = dialog.getByRole('button', { name: 'New pairing code' });
      await newCode.waitFor();
      expect(await newCode.isDisabled()).toBe(true);
      await p.screenshot({
        path: path.join(evidence, 'paired-pinned.png'),
        animations: 'disabled',
      });
      await dialog.getByRole('button', { name: 'Stop tablet session' }).click();
      await dialog.getByRole('button', { name: 'Start tablet pairing' }).waitFor();
      await expect(fetch(origin + '/')).rejects.toThrow();
      await dialog.getByRole('button', { name: 'Start tablet pairing' }).click();
      await field.waitFor();
      await dialog.locator('output').waitFor();
      await dialog.getByRole('button', { name: 'Stop tablet session' }).click();
      await dialog.getByRole('button', { name: 'Start tablet pairing' }).waitFor();
      await p.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      const pendingWrite: { route?: import('playwright').Route } = {};
      await p.route('**/__pptd/transactions', (route: import('playwright').Route) => {
        pendingWrite.route = route;
      });
      const text = p.locator('[data-hd-element-id="title"]');
      await text.last().click();
      await p.keyboard.press('Enter');
      const editable = p.locator('[contenteditable]:not([contenteditable="false"])').first();
      await editable.waitFor();
      await editable.press('Control+a');
      await editable.pressSequentially('Pending draft');
      await p.mouse.click(595, 600);
      await p.waitForTimeout(450);
      await btn.click();
      await p.waitForTimeout(300);
      await p.screenshot({
        path: path.join(evidence, 'draft-guard-debug.png'),
        animations: 'disabled',
      });
      const begin = dialog.getByRole('button', { name: 'Start tablet pairing' });
      await begin.waitFor();
      expect(await begin.isDisabled()).toBe(true);
      expect(
        await dialog.getByText('Open and save an editable slide before pairing.').count(),
      ).toBe(1);
      await p.screenshot({
        path: path.join(evidence, 'held-draft-guard.png'),
        animations: 'disabled',
      });
      await pendingWrite.route?.abort();
      await p.close();
      const another = await startPage(true);
      const anotherDialog = another.locator('[data-hd-tablet-dialog]');
      await another.locator('[data-hd-open-tablet-companion]').click();
      await anotherDialog.getByRole('button', { name: 'Start tablet pairing' }).click();
      const openOrigin = await anotherDialog.locator('output').textContent();
      expect(await fs.readFile(path.join(demo, 'pages/one.page'), 'utf8')).toBe(native);
      expect(await fs.readFile(sibling, 'utf8')).toBe(other);
      await web.close();
      await expect(fetch(openOrigin + '/')).rejects.toThrow();
    } finally {
      await browser.close();
      await web.close();
    }
  },
  90000,
);
