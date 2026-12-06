import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { readSessionDiscovery } from './client';
import { createPptdStaticServer } from './static-server';

it.runIf(process.env.HD_APPEARANCE_REAL === '1')(
  'renders and slides the default glass lens, then persists Classic without changing theme',
  async () => {
    const root = process.cwd();
    const require = createRequire(path.join(root, 'packages/core/package.json'));
    const { chromium } = require('playwright');
    const { initializeProject } = require(
      path.join(root, 'packages/core/src/pptd/project-initialize.cjs'),
    );
    const demo = await fs.mkdtemp(path.join(os.tmpdir(), 'hd-appearance-'));
    const dir = path.join(root, '.verification/glass-ab/appearance');
    await fs.mkdir(dir, { recursive: true });
    const { entry } = await initializeProject(path.join(demo, 'deck'), {
      title: 'Glass and Classic',
    });
    process.env.HUANDENG_DECK = entry;
    process.env.HUANDENG_RUNTIME_DIR = path.join(demo, 'runtime');
    const server = await createPptdStaticServer({
      clientRoot: path.join(root, 'packages/core/dist/editor'),
      port: 0,
    });
    const browser = await chromium.launch({ headless: true });
    try {
      const discovery = await readSessionDiscovery({ entry, url: server.url });
      const response = await fetch(server.url + '/__pptd/auth/launch', {
        method: 'POST',
        headers: { 'x-huandeng-launcher': discovery.launcherToken },
      });
      expect(response.ok).toBe(true);
      const { ticket } = await response.json();
      const page = await browser.newPage({
        viewport: { width: 1048, height: 770 },
        locale: 'en-US',
        deviceScaleFactor: 1,
        colorScheme: 'light',
        reducedMotion: 'no-preference',
      });
      const errors: string[] = [];
      page.on('pageerror', (e: Error) => errors.push(String(e)));
      await page.goto(server.url + '/huandeng#huandeng-launch=' + encodeURIComponent(ticket));
      const view = page.locator('.hd-editor');
      const nav = page.locator('.hd-navigation-tabs');
      const appearance = () => page.locator('html').getAttribute('data-hd-appearance');
      const background = () => view.evaluate((el: Element) => getComputedStyle(el).backgroundImage);
      await nav.locator('[aria-pressed="true"]').waitFor();
      // The insert row must remain fully reachable with both side panels open.
      const toolbar = page.locator('.hd-editor-toolbar');
      await page
        .locator('[data-hd-draw-toolbar]')
        .getByRole('button', { name: 'Pen', exact: true })
        .waitFor();
      expect(await toolbar.evaluate((el: Element) => getComputedStyle(el).flexWrap)).toBe('nowrap');
      for (const width of [1440, 1048, 880]) {
        await page.setViewportSize({ width, height: 770 });
        await expect
          .poll(() =>
            toolbar.evaluate((el: Element) => {
              const outer = el.getBoundingClientRect();
              return Array.from(el.querySelectorAll('button'))
                .filter((btn) => btn.getClientRects().length > 0)
                .every((btn) => {
                  const r = btn.getBoundingClientRect();
                  return (
                    r.left >= outer.left - 1 &&
                    r.right <= outer.right + 1 &&
                    r.top >= outer.top - 1 &&
                    r.bottom <= outer.bottom + 1
                  );
                });
            }),
          )
          .toBe(true);
        await page.screenshot({ path: path.join(dir, 'toolbar-' + width + '.png') });
      }
      const media = toolbar.getByRole('button', { name: 'Media', exact: true });
      const shape = toolbar.getByRole('button', { name: /shape/i });
      for (const trigger of [media, shape]) {
        expect(await trigger.getAttribute('aria-haspopup')).toBe('menu');
        expect(await trigger.locator('svg').count()).toBe(1);
      }
      await media.focus();
      await media.press('Enter');
      await page.getByRole('menuitem', { name: 'Image or GIF', exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await shape.click();
      await page.getByRole('menuitem', { name: 'Curve', exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await page.setViewportSize({ width: 1048, height: 770 });
      await expect.poll(appearance).toBe('glass');
      await expect.poll(background).toMatch(/radial-gradient/);
      await nav.locator('[data-hd-editor-sidebar="pages"]').click();
      await page.waitForTimeout(360);
      await page.screenshot({ path: path.join(dir, 'glass.png') });
      await nav.evaluate((el: HTMLElement) => {
        const values: number[] = [];
        (window as Window & { glassLensSamples?: number[] }).glassLensSamples = values;
        function sample() {
          values.push(parseFloat(getComputedStyle(el, '::after').translate));
          if (values.length < 35) requestAnimationFrame(sample);
        }
        requestAnimationFrame(sample);
      });
      await nav.locator('[data-hd-resource-menu]').click();
      await page.locator('[data-hd-editor-sidebar="files"]').click();
      await expect
        .poll(() =>
          page.evaluate(
            () => (window as Window & { glassLensSamples?: number[] }).glassLensSamples?.length,
          ),
        )
        .toBe(35);
      // The fixed animation sample can finish just before a busy renderer settles.
      // Check the actual final geometry independently, while keeping motion samples.
      await expect
        .poll(() =>
          nav.evaluate((el: HTMLElement) => {
            const target = el.querySelector<HTMLElement>('[data-hd-resource-menu]');
            return Math.abs(
              parseFloat(getComputedStyle(el, '::after').translate) -
                ((target?.offsetLeft ?? 0) + 1),
            );
          }),
        )
        .toBeLessThan(0.5);
      const values = await page.evaluate(
        () => (window as Window & { glassLensSamples?: number[] }).glassLensSamples ?? [],
      );
      const separation = await nav.evaluate((el: HTMLElement) => {
        const pages = el.querySelector<HTMLElement>('[data-hd-editor-sidebar="pages"]');
        const resources = el.querySelector<HTMLElement>('[data-hd-resource-menu]');
        return (resources?.offsetLeft ?? 0) - (pages?.offsetLeft ?? 0);
      });
      expect(separation).toBeGreaterThan(0);
      const settled = await nav.evaluate((el: HTMLElement) =>
        parseFloat(getComputedStyle(el, '::after').translate),
      );
      expect(settled - values[0]).toBeCloseTo(separation, 0);
      expect(values.some((v: number) => v > values[0] + 2 && v < values.at(-1)! - 2)).toBe(true);
      await page.getByRole('button', { name: 'Workspace settings', exact: true }).click();
      const choice = page.getByRole('combobox', { name: 'Appearance', exact: true });
      expect(await choice.inputValue()).toBe('glass');
      await choice.selectOption('classic');
      await expect.poll(appearance).toBe('classic');
      await expect.poll(background).toBe('none');
      await page.reload();
      await expect.poll(appearance).toBe('classic');
      expect(
        await page.locator('html').evaluate((el: Element) => el.classList.contains('dark')),
      ).toBe(false);
      await nav.locator('[data-hd-resource-menu]').click();
      await page.locator('[data-hd-editor-sidebar="project"]').click();
      await page.screenshot({ path: path.join(dir, 'classic.png') });
      await page.getByRole('button', { name: 'Workspace settings', exact: true }).click();
      await choice.selectOption('glass');
      await expect.poll(background).toMatch(/radial-gradient/);
      expect(errors).toEqual([]);
      await fs.writeFile(
        path.join(dir, 'motion.json'),
        JSON.stringify({ values, classicSurvivesReload: true, sameTheme: true }, null, 2),
      );
    } finally {
      await browser.close();
      await server.close();
    }
  },
  45000,
);
