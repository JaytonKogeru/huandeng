import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { expect, it } from 'vitest';
import { parse } from 'yaml';
import { connectClient, readSessionDiscovery } from './client';
import { createPptdStaticServer } from './static-server';
import type { PptdElement, TransactionRequest } from './types';

it.runIf(process.env.HUANDENG_STUDIO_CANVAS === '1')(
  'draws, hands off a selected stroke and edits native objects on the same rendered slide',
  async () => {
    const root = process.cwd();
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'hd-unified-canvas-'));
    const entry = path.join(home, 'deck.pptd');
    await fs.mkdir(path.join(home, 'pages'));
    await fs.writeFile(
      entry,
      'title: DNA Tensegrity Triangles\nsize: [960, 540]\npages: [pages/one.page]\n',
    );
    const source = path.join(home, 'pages/one.page');
    const native = {
      elementId: 'native-title',
      elementType: 'text',
      bounds: [55, 55, 700, 65],
      content: { text: 'DNA tensegrity triangles', fontSize: 40 },
    };
    await fs.writeFile(
      source,
      JSON.stringify({ elements: [native], notes: 'Use original source diagram.' }),
    );
    process.env.HUANDENG_DECK = entry;
    process.env.HUANDENG_RUNTIME_DIR = path.join(home, 'runtime');
    process.env.HUANDENG_READ_ONLY = '0';
    const server = await createPptdStaticServer({
      clientRoot: path.join(root, 'packages/core/dist/editor'),
      port: 0,
    });
    const browser = await chromium.launch();
    try {
      const discovery = await readSessionDiscovery({ entry, url: server.url });
      const auth = await fetch(server.url + '/__pptd/auth/launch', {
        method: 'POST',
        headers: { 'x-huandeng-launcher': discovery.launcherToken },
      });
      expect(auth.ok).toBe(true);
      const { ticket } = await auth.json();
      const page = await browser.newPage({
        viewport: { width: 1260, height: 810 },
        locale: 'en-US',
      });
      page.setDefaultTimeout(4300);
      const rendererErrors: string[] = [];
      page.on('pageerror', (error) => rendererErrors.push(error.message));
      await page.addInitScript(() => {
        let clip = '';
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async (text: string) => {
              clip = text;
            },
            readText: async () => clip,
          },
        });
      });
      await page.goto(server.url + '/huandeng#huandeng-launch=' + encodeURIComponent(ticket));
      const canvas = page.locator('[data-hd-editor-canvas]');
      await canvas.waitFor();
      const live = page.locator('[data-osd-canvas]').first();
      await live.waitFor();
      const initial = await canvas.elementHandle();
      const stableCanvas = async () =>
        expect(await canvas.evaluate((el, saved) => el === saved, initial)).toBe(true);
      const sourceSnapshot = async () => parse(await fs.readFile(source, 'utf8'));
      const brush = page
        .locator('[data-hd-draw-toolbar]')
        .getByRole('button', { name: 'Pen', exact: true });
      await brush.click({ timeout: 2500 });
      await stableCanvas();
      const ink = page.locator('[data-hd-insertion-layer="ink"]');
      const box = await ink.boundingBox();
      if (!box) throw new Error('Pen did not arm on the native slide');
      const xy = ([x, y]: number[]) => [box.x + x * box.width, box.y + y * box.height] as const;
      await page.mouse.move(...xy([0.21, 0.72]));
      await page.mouse.down();
      try {
        for (const p of [
          [0.24, 0.64],
          [0.32, 0.42],
          [0.45, 0.63],
          [0.52, 0.73],
        ])
          await page.mouse.move(...xy(p), { steps: 5 });
      } finally {
        await page.mouse.up();
      }
      await expect.poll(async () => (await sourceSnapshot()).elements.length).toBe(2);
      const stroke = (await sourceSnapshot()).elements.find(
        (e: { inkStroke?: boolean }) => e.inkStroke,
      );
      expect(stroke).toMatchObject({ inkStroke: true, inkAuthor: 'human' });
      expect((await sourceSnapshot()).elements[0]).toEqual(native);
      await page
        .locator('[data-hd-draw-toolbar]')
        .getByRole('button', { name: 'Select', exact: true })
        .click();
      await stableCanvas();
      await page.getByRole('tab', { name: 'Layers', exact: true }).click();
      const strokeRow = page.locator('[data-hd-layer="' + stroke.elementId + '"]');
      await strokeRow.click();
      expect(await strokeRow.getAttribute('aria-pressed')).toBe('true');
      const agent = page.locator('[data-hd-agent-entry]');
      await agent.click();
      const section = page.locator('[data-hd-canvas-handoff]');
      await section
        .getByRole('textbox', { name: 'Drawing brief' })
        .fill('Complete this outline as a drawing above mine.');
      await section.getByRole('button', { name: 'Copy Canvas prompt' }).click();
      const prompt = await page.evaluate(() => navigator.clipboard.readText());
      expect(prompt).toContain(stroke.elementId);
      expect(prompt).toContain('inkAuthor');
      await page.keyboard.press('Escape');
      await stableCanvas();

      const writer = await connectClient({ entry });
      const saved = await writer.session();
      const id = saved.pages[0].pageId;
      const beforeProposal = await sourceSnapshot();
      // The agent closes the triangle using the endpoints of the selected user stroke.
      const [x, y, w, h] = stroke.bounds;
      const [vx, vy] = stroke.viewBox;
      const points = (stroke.points as string).split(' ').map((pt) => pt.split(',').map(Number));
      const ends = [points[0], points[points.length - 1]].map(([px, py]) => [
        x + (px * w) / vx,
        y + (py * h) / vy,
      ]);
      const bottomLeft = Math.min(ends[0][0], ends[1][0]);
      const bottomTop = Math.min(ends[0][1], ends[1][1]);
      const lineW = Math.abs(ends[1][0] - ends[0][0]);
      const lineH = Math.max(1, Math.abs(ends[1][1] - ends[0][1])) + 8;
      const aY = ends[0][1] - bottomTop + 4;
      const bY = ends[1][1] - bottomTop + 4;
      const ai: PptdElement = {
        elementId: 'ai-return-arm',
        elementType: 'line',
        name: 'Triangle base',
        inkStroke: true,
        inkAuthor: 'agent',
        bounds: [bottomLeft, bottomTop - 4, lineW, lineH],
        viewBox: [lineW, lineH],
        points: '0,' + aY + ' ' + lineW + ',' + bY,
        inkOutline:
          '0,' +
          (aY - 3) +
          ' ' +
          lineW +
          ',' +
          (bY - 3) +
          ' ' +
          lineW +
          ',' +
          (bY + 3) +
          ' 0,' +
          (aY + 3),
        border: { color: '#1a80a8', width: 6 },
      };
      const transaction: TransactionRequest = {
        requestId: randomUUID(),
        actor: 'canvas-e2e-ai',
        deckId: saved.deckId,
        expected: {
          pages: { [id]: saved.pages[0].pageRevision },
          metadata: saved.metadataRevision,
        },
        operations: [{ op: 'element.add', pageId: id, element: ai }],
      };
      const preview = await writer.preview(transaction);
      await writer.request('/proposals', {
        transaction,
        previewHash: preview.previewHash,
        title: 'AI drawing · return arm',
      });
      expect(await sourceSnapshot()).toEqual(beforeProposal);
      await agent.click();
      await page.locator('[data-hd-agent-connection] [data-hd-open-activity]').click();
      const activity = page.getByTestId('project-activity');
      await activity.locator('[data-hd-review-proposals]').click();
      const review = page.locator('[data-hd-proposal-inbox]');
      await review.getByRole('button', { name: /AI drawing/ }).click();
      const after = review
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: 'Proposed slide' }) });
      await after.getByRole('heading', { name: 'Proposed slide' }).waitFor();
      await expect.poll(() => after.locator('svg polygon').count()).toBeGreaterThanOrEqual(2);
      const before = review
        .locator('section')
        .filter({ has: page.getByRole('heading', { name: 'Current saved slide' }) });
      expect(await before.locator('svg polygon').count()).toBe(1);
      const evidence = path.join(root, '.verification/studio-canvas-evidence');
      await fs.mkdir(evidence, { recursive: true });
      await page.screenshot({ path: path.join(evidence, '02-ai-review.png') });
      await review.getByRole('button', { name: 'Accept proposal' }).click();
      await expect.poll(async () => (await sourceSnapshot()).elements.length).toBe(3);
      const accepted = await sourceSnapshot();
      expect(accepted.elements.slice(0, 2)).toEqual(beforeProposal.elements);
      expect(accepted.notes).toBe(beforeProposal.notes);
      const receipt = page.locator('[data-hd-operation-review]');
      await receipt.getByRole('button', { name: 'Close', exact: true }).click();
      await receipt.waitFor({ state: 'hidden' });
      if (await activity.isVisible())
        await activity.getByRole('button', { name: 'Close Activity' }).click();
      await stableCanvas();
      expect(await page.locator('[data-hd-layer="ai-return-arm"]').innerText()).toContain('AI');
      expect(await strokeRow.innerText()).toContain('You');
      await page.screenshot({ path: path.join(evidence, '03-same-slide-layers.png') });
      const titleRow = page.locator('[data-hd-layer="native-title"]');
      await titleRow.click();
      expect(await titleRow.getAttribute('aria-pressed')).toBe('true');
      await page.getByRole('tab', { name: 'Properties', exact: true }).click();
      await canvas.locator('[data-hd-element-id="native-title"]').dblclick();
      const editor = canvas.getByRole('textbox').first();
      await editor.fill('Tensegrity triangle geometry');
      await page.keyboard.press('Control+Enter');
      await expect
        .poll(async () => (await sourceSnapshot()).elements[0].content.text)
        .toBe('Tensegrity triangle geometry');
      expect((await sourceSnapshot()).elements.slice(1)).toEqual(accepted.elements.slice(1));
      await stableCanvas();

      await page
        .locator('[data-hd-draw-toolbar]')
        .getByRole('button', { name: 'Erase stroke' })
        .click();
      const painted = canvas
        .locator('[data-hd-element-id="' + stroke.elementId + '"] polygon:not([data-hd-ink-hit])')
        .first();
      const point = await painted.evaluate((el) => {
        const polygon = el as SVGPolygonElement;
        const p = polygon
          .getPointAtLength(polygon.getTotalLength() * 0.24)
          .matrixTransform(polygon.getScreenCTM() ?? undefined);
        return [p.x, p.y] as const;
      });
      await page.mouse.click(...point);
      await expect.poll(async () => (await sourceSnapshot()).elements.length).toBe(2);
      expect((await sourceSnapshot()).elements[1]).toEqual(accepted.elements[2]);
      const undo = page.getByRole('button', { name: /^Undo/ });
      await expect.poll(() => undo.isEnabled()).toBe(true);
      await canvas.press('Control+z');
      await expect.poll(async () => (await sourceSnapshot()).elements.length).toBe(3);
      await page
        .locator('[data-hd-draw-toolbar]')
        .getByRole('button', { name: 'Select', exact: true })
        .click();
      await page.reload();
      await canvas.waitFor();
      await page.getByRole('tab', { name: 'Layers', exact: true }).click();
      await strokeRow.waitFor();
      await page.locator('[data-hd-layer="ai-return-arm"]').waitFor();
      await page.setViewportSize({ width: 1040, height: 760 });
      await expect
        .poll(() =>
          page.locator('[data-hd-draw-toolbar]').evaluate((el) => el.scrollWidth - el.clientWidth),
        )
        .toBe(0);
      await page.screenshot({ path: path.join(evidence, '04-narrow-reopened.png') });
      expect(rendererErrors).toEqual([]);
    } finally {
      await browser.close();
      await server.close();
    }
  },
  65000,
);
