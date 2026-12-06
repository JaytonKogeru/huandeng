import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { afterEach, expect, it, vi } from 'vitest';
import { connectClient, readSessionDiscovery } from './client';
import { projectTestDirectory } from './project-directory.test-utils';
import { rasterPaintArtifact } from './raster-paint-layer';
import { createPptdStaticServer } from './static-server';

afterEach(() => vi.unstubAllEnvs());
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

it.runIf(process.env.HUANDENG_KLECKS_INTEGRATED === '1')(
  'continues an existing layered PSD through the released Editor without changing native objects',
  async () => {
    const [psd, png] = await Promise.all([
      fs.readFile(new URL('./fixtures/legacy-paint.psd', import.meta.url)),
      fs.readFile(new URL('./fixtures/legacy-paint.png', import.meta.url)),
    ]);
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);
    expect(psd.subarray(0, 4).toString()).toBe('8BPS');
    expect([psd.readUInt32BE(18), psd.readUInt32BE(14)]).toEqual([width, height]);
    const temp = await projectTestDirectory('hd-legacy-paint-');
    const project = path.join(temp, 'project');
    const entry = path.join(project, 'deck.pptd');
    const runtime = path.join(temp, 'runtime');
    const oldPsd = digest(psd);
    const oldPng = digest(png);
    const media = 'media/imported';
    const artId = 'legacy-layered-art';
    const title = {
      elementId: 'native-title',
      elementType: 'text',
      bounds: [48, 29, 340, 54],
      content: { text: 'Native title stays editable', fontSize: 29 },
    };
    const art = {
      elementId: artId,
      elementType: 'image',
      bounds: [0, 0, width, height] as [number, number, number, number],
      src: media + '/' + oldPng + '.png',
      sourceArtifact: {
        kind: 'raster-paint',
        format: 'psd',
        path: media + '/' + oldPsd + '.psd',
        revision: 'sha256:' + oldPsd,
        pngRevision: 'sha256:' + oldPng,
      },
    };
    expect(rasterPaintArtifact(art)).toBeTruthy();
    await fs.mkdir(path.join(project, media), { recursive: true });
    await fs.mkdir(path.join(project, 'pages'));
    await fs.writeFile(path.join(project, art.src), png);
    await fs.writeFile(path.join(project, art.sourceArtifact.path), psd);
    await fs.writeFile(
      entry,
      'title: Legacy artwork acceptance\nsize: [' +
        width +
        ',' +
        height +
        ']\npages: [pages/slide.page, pages/blank.page]\n',
    );
    await fs.writeFile(
      path.join(project, 'pages/slide.page'),
      JSON.stringify({ elements: [art, title], notes: 'Keep these notes' }),
    );
    await fs.writeFile(
      path.join(project, 'pages/blank.page'),
      JSON.stringify({ elements: [], notes: '' }),
    );
    vi.stubEnv('HUANDENG_DECK', entry);
    vi.stubEnv('HUANDENG_RUNTIME_DIR', runtime);
    vi.stubEnv('HUANDENG_READ_ONLY', '0');
    const clientRoot =
      process.env.HUANDENG_KLECKS_EDITOR_ROOT ??
      path.join(process.cwd(), 'packages/core/dist/editor');
    const server = await createPptdStaticServer({ clientRoot, port: 0 });
    try {
      const client = await connectClient({ entry });
      const [slide, blank] = (await client.session()).pages;
      const record = await readSessionDiscovery({ entry, url: server.url });
      const authorize = async () =>
        (
          await fetch(server.url + '/__pptd/auth/launch', {
            method: 'POST',
            headers: { 'x-huandeng-launcher': record.launcherToken },
          })
        ).json() as Promise<{ ticket: string }>;
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage({
          locale: 'en-US',
          viewport: { width: 1360, height: 900 },
        });
        await page.addInitScript(() => localStorage.setItem('huandeng:ui-locale', 'en'));
        const visit = async (id: string) => {
          const { ticket } = await authorize();
          await page.goto(
            server.url +
              '/huandeng?page=' +
              encodeURIComponent(id) +
              '#huandeng-launch=' +
              encodeURIComponent(ticket),
          );
          await page.locator('[data-hd-editor-canvas]').waitFor({ state: 'visible' });
        };
        const agent = () => page.locator('[data-hd-agent-entry]').click();
        const openPaint = page.locator('[data-hd-open-paint-handoff]');
        await visit(blank.pageId);
        await agent();
        await page.locator('[data-hd-agent-connection]').waitFor();
        expect(await openPaint.count()).toBe(1);
        await openPaint.click();
        await page
          .locator('[data-hd-inline-paint]')
          .frameLocator('iframe')
          .locator('canvas.hd-paint-slide-surface')
          .waitFor({ timeout: 20000 });
        expect(
          (await client.session()).pages.find((item) => item.pageId === blank.pageId)?.data
            .elements,
        ).toEqual([]);
        await expect
          .poll(() => page.getByRole('button', { name: 'Open PSD draft', exact: true }).isEnabled())
          .toBe(true);
        await page.getByRole('button', { name: 'Edit objects', exact: true }).click();
        await page.locator('[data-hd-editor-canvas]').waitFor({ state: 'visible' });

        await visit(slide.pageId);
        await agent();
        await openPaint.click();
        const paint = page.locator('[data-hd-inline-paint]');
        const frame = paint.frameLocator('iframe');
        const canvas = frame.locator('canvas.hd-paint-slide-surface');
        await canvas.waitFor({ timeout: 20000 });
        await expect.poll(() => paint.getByRole('status').textContent()).toBe('');
        const rectangles = await canvas.evaluateAll((parts) =>
          parts.map((part) => ({
            width: part.clientWidth,
            height: part.clientHeight,
            x: part.getBoundingClientRect().x,
            y: part.getBoundingClientRect().y,
          })),
        );
        const target = rectangles.find((r) => r.width >= 450 && r.height >= 250);
        const iframe = await paint.locator('iframe').boundingBox();
        if (!target || !iframe) throw new Error('Painting surface is missing.');
        const xy = (x: number, y: number) =>
          [
            iframe.x + target.x + x * target.width,
            iframe.y + target.y + y * target.height,
          ] as const;
        await page.mouse.move(...xy(0.35, 0.5));
        await page.mouse.down();
        await page.mouse.move(...xy(0.46, 0.6), { steps: 8 });
        await page.mouse.move(...xy(0.6, 0.52), { steps: 8 });
        await page.mouse.up();
        await expect
          .poll(() => paint.getByRole('status').textContent())
          .toBe('Unsaved painting changes');
        const originalPage = (await client.session()).pages.find(
          (item) => item.pageId === slide.pageId,
        );
        expect(await page.locator('[data-hd-export]').isDisabled()).toBe(true);
        expect(await page.locator('[data-hd-presentation-menu]').isDisabled()).toBe(true);
        expect(await page.getByRole('button', { name: 'Undo', exact: true }).isDisabled()).toBe(
          true,
        );
        expect(
          await page.evaluate(() => {
            const event = new Event('beforeunload', { cancelable: true });
            window.dispatchEvent(event);
            return event.defaultPrevented;
          }),
        ).toBe(true);
        await paint.getByRole('button', { name: 'Open PSD draft' }).focus();
        await page.keyboard.press('Control+z');
        await page.keyboard.press('F5');
        expect(
          (await client.session()).pages.find((item) => item.pageId === slide.pageId)?.pageRevision,
        ).toBe(originalPage?.pageRevision);
        await page.getByRole('button', { name: 'Workspace settings', exact: true }).click();
        const settings = page.locator('[data-hd-workspace-settings]');
        const language = settings
          .locator('select')
          .filter({ has: page.locator('option[value="zh-CN"]') });
        await language.selectOption('zh-CN');
        await expect.poll(() => page.locator('html').getAttribute('lang')).toBe('zh-CN');
        await language.selectOption('en');
        await expect.poll(() => page.locator('html').getAttribute('lang')).toBe('en');
        await page.keyboard.press('Escape');
        await settings.waitFor({ state: 'hidden' });
        await expect
          .poll(() => paint.getByRole('status').textContent())
          .toBe('Unsaved painting changes');
        const submit = async () => {
          await frame.getByText('Save to slide', { exact: true }).first().click();
          await frame.getByRole('button', { name: 'Save to slide', exact: true }).click();
          await expect
            .poll(() => paint.getByRole('status').textContent(), { timeout: 15000 })
            .toBe('Painting saved');
        };
        await submit();
        const saved = async () =>
          (await client.session()).pages.find((value) => value.pageId === slide.pageId);
        const artwork = async () => {
          const element = (await saved())?.data.elements.find((value) => value.elementId === artId);
          return element ? rasterPaintArtifact(element) : null;
        };
        await expect
          .poll(async () => (await artwork())?.revision, { timeout: 15000 })
          .not.toBe(art.sourceArtifact.revision);
        const updated = await artwork();
        expect(updated).toBeTruthy();
        if (!updated) throw new Error('The saved painting is missing.');
        const actual = await saved();
        expect(actual?.data.elements.find((value) => value.elementId === title.elementId)).toEqual(
          title,
        );
        expect(actual?.data.notes).toBe('Keep these notes');
        expect(await fs.readFile(path.join(project, art.sourceArtifact.path))).toEqual(psd);
        const written = await fs.readFile(path.join(project, updated.path));
        expect(written.subarray(0, 4).toString()).toBe('8BPS');
        expect('sha256:' + digest(written)).toBe(updated.revision);
        const layerCount = (image: Buffer) => {
          let offset = 26;
          for (let index = 0; index < 2; index++) offset += 4 + image.readUInt32BE(offset); // Color-mode data and image resources.
          return Math.abs(image.readInt16BE(offset + 8)); // Layer and mask section headers.
        };
        expect(layerCount(psd)).toBe(3);
        expect(layerCount(written)).toBe(3);
        await page.getByRole('button', { name: 'Edit objects' }).click();
        await page.locator('[data-hd-editor-canvas]').waitFor({ state: 'visible' });
        await agent();
        await openPaint.click();
        await canvas.waitFor({ timeout: 20000 });
        await expect.poll(() => paint.getByRole('status').textContent()).toBe('');
        expect(await artwork()).toEqual(updated);
        const picker = page.waitForEvent('filechooser');
        await paint.getByRole('button', { name: 'Open PSD draft' }).click();
        await (await picker).setFiles({
          name: 'Legacy.psd',
          mimeType: 'image/vnd.adobe.photoshop',
          buffer: psd,
        });
        await expect
          .poll(() => paint.getByRole('status').textContent(), { timeout: 15000 })
          .toBe('Unsaved painting changes');
        expect(await artwork()).toEqual(updated);
        await submit();
        const recovered = await artwork();
        if (!recovered) throw new Error('The recovered painting is missing.');
        expect(recovered.revision).not.toBe(updated.revision);
        expect(layerCount(await fs.readFile(path.join(project, recovered.path)))).toBe(3);
        expect(
          (await saved())?.data.elements.find((value) => value.elementId === title.elementId),
        ).toEqual(title);
      } finally {
        await browser.close();
      }
    } finally {
      await server.close();
    }
  },
  75000,
);
