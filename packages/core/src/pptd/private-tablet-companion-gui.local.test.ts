import { createHash, randomBytes, X509Certificate } from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { request as secureRequest, createServer as secureServer } from 'node:https';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { connectClient, readSessionDiscovery } from './client';
import { companionProxyHeader } from './companion-boundary';
import { createPptdStaticServer } from './static-server';

it.runIf(process.env.HUANDENG_PRIVATE_TABLET_GUI === '1')(
  'explicit GUI private mode uses only its pinned TLS profile and is stoppable',
  async () => {
    const root = process.cwd(),
      demo = await fs.mkdtemp(path.join(os.tmpdir(), 'hd-tablet-private-gui-'));
    const evidence = path.join(root, '.verification/android-sync/tablet-private-gui');
    const entry = path.join(demo, 'deck.pptd'),
      slide = path.join(demo, 'pages/one.page');
    await fs.mkdir(evidence, { recursive: true });
    await fs.mkdir(path.dirname(slide), { recursive: true });
    await fs.writeFile(
      entry,
      `title: Private tablet synthetic
size: [960,540]
pages: [pages/one.page]
`,
    );
    const native = JSON.stringify({
      elements: [
        {
          elementId: 'title',
          elementType: 'text',
          bounds: [80, 80, 500, 75],
          content: { text: 'Private test slide', fontSize: 36 },
        },
      ],
    });
    await fs.writeFile(slide, native);
    const free = createServer();
    await new Promise<void>((r) => free.listen(0, '127.0.0.1', r));
    const port = (free.address() as AddressInfo).port;
    await new Promise<void>((r) => {
      free.close(() => r());
    });
    const synthetic = path.join(root, '.verification/android-sync/paired/strict-tls');
    const [key, cert] = await Promise.all(
      ['key.pem', 'cert.pem'].map((f) => fs.readFile(path.join(synthetic, f))),
    );
    const credential = randomBytes(32).toString('base64url');
    let origin = '';
    const proxy = secureServer({ key, cert }, (br, reply) => {
      if (br.headers.host !== new URL(origin).host) {
        reply.writeHead(403).end();
        return;
      }
      const upstream = request(
        'http://127.0.0.1:' + port + (br.url ?? '/'),
        {
          method: br.method,
          agent: false,
          headers: {
            host: br.headers.host,
            ...(br.headers.origin ? { origin: br.headers.origin } : {}),
            ...(br.headers.authorization ? { authorization: br.headers.authorization } : {}),
            ...(br.headers['content-type'] ? { 'content-type': br.headers['content-type'] } : {}),
            ...(br.headers['content-length']
              ? { 'content-length': br.headers['content-length'] }
              : {}),
            [companionProxyHeader]: credential,
          },
        },
        (res) => {
          if ((res.statusCode ?? 0) >= 400 && br.url?.startsWith('/paint/'))
            console.log(
              'Upstream',
              res.statusCode,
              res.headers['content-type'],
              res.headers['connection'],
            );
          reply.writeHead(res.statusCode ?? 502, res.headers);
          res.pipe(reply);
        },
      );
      upstream.on('error', () => reply.writeHead(502).end());
      br.pipe(upstream);
    });
    proxy.on('clientError', (e, socket) => {
      if (!e.message.includes('certificate unknown')) console.log('TLS parser', e.message);
      socket.destroy();
    });
    await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r));
    origin = 'https://127.0.0.1:' + (proxy.address() as AddressInfo).port;
    const via = (suffix: string, opt: { headers?: Record<string, string>; body?: unknown } = {}) =>
      new Promise<{ status: number; data: Buffer }>((ok, fail) => {
        const req = secureRequest(
          origin + suffix,
          { ca: cert, method: opt.body === undefined ? 'GET' : 'POST', headers: opt.headers },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (b: Buffer) => chunks.push(b));
            res.on('end', () => ok({ status: res.statusCode ?? 0, data: Buffer.concat(chunks) }));
          },
        );
        req.on('error', fail);
        req.end(opt.body === undefined ? undefined : JSON.stringify(opt.body));
      });
    // Profile not in project, provided only through this process environment.
    const profile = path.join(
      await fs.mkdtemp(path.join(os.tmpdir(), 'hd-private-profile-')),
      'operator-private-profile.json',
    );
    await fs.writeFile(
      profile,
      JSON.stringify({ version: 1, port, browserOrigin: origin, credential }),
      { mode: 0o600 },
    );
    process.env.HUANDENG_DECK = entry;
    process.env.HUANDENG_RUNTIME_DIR = path.join(demo, 'run');
    process.env.HUANDENG_READ_ONLY = '0';
    process.env.HUANDENG_DESKTOP_HOST = '1';
    process.env.HUANDENG_COMPANION_PRIVATE_PROFILE = profile;
    const web = await createPptdStaticServer({
      clientRoot: path.join(root, 'packages/core/dist/editor'),
      port: 0,
    });
    const discovery = await readSessionDiscovery({ entry, url: web.url });
    const client = await connectClient({ entry, url: web.url });
    await expect(client.request('/companion/status')).rejects.toMatchObject({
      code: 'UI_APPROVAL_REQUIRED',
    });
    const snapshot = await client.session(),
      chosen = snapshot.pages[0];
    const scope = {
      deckId: snapshot.deckId,
      pageId: chosen.pageId,
      pageRevision: chosen.pageRevision,
      renderRevision: chosen.renderRevision,
    };
    const req = createRequire(path.join(root, 'packages/core/package.json'));
    const { chromium } = req('playwright');
    const pin = createHash('sha256')
      .update(new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' }))
      .digest('base64');
    const browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--ignore-certificate-errors-spki-list=' + pin],
    });
    try {
      const bridge = await fetch(web.url + '/__pptd/auth/ui', {
        method: 'POST',
        headers: { 'x-huandeng-launcher': discovery.launcherToken },
      });
      const localToken = (await bridge.json()).token;
      const spoof = await fetch(web.url + '/__pptd/companion/start', {
        method: 'POST',
        headers: { 'x-huandeng-token': localToken, 'content-type': 'application/json' },
        body: JSON.stringify({
          ...scope,
          mode: 'private',
          browserOrigin: 'https://attacker.invalid',
          credential: 'test',
        }),
      });
      expect(spoof.status).toBe(400);
      const status = await (
        await fetch(web.url + '/__pptd/companion/status', {
          headers: { 'x-huandeng-token': localToken },
        })
      ).text();
      expect(JSON.parse(status)).toEqual({ running: false, paired: 0, privateConfigured: 'ready' });
      expect(status).not.toContain(credential);
      const p = await browser.newPage({ viewport: { width: 1360, height: 860 }, locale: 'en-US' });
      p.setDefaultTimeout(10000);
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
      await p.goto(web.url + '/huandeng#huandeng-launch=' + encodeURIComponent(ticket));
      await p.locator('[data-hd-open-tablet-companion]').click();
      const dialog = p.locator('[data-hd-tablet-dialog]');
      await p.screenshot({
        path: path.join(evidence, 'two-start-modes.png'),
        animations: 'disabled',
      });
      await dialog.getByRole('button', { name: 'Start tablet pairing', exact: true }).click();
      const address = dialog.locator('output');
      expect(await address.textContent()).toMatch(/^http:\/\/127\.0\.0\.1:/u);
      expect((await via('/')).status).toBe(502);
      await dialog.getByRole('button', { name: 'Stop tablet session' }).click();
      await dialog.getByRole('button', { name: 'Start private tablet pairing' }).click();
      expect(await address.textContent()).toBe(origin);
      expect((await fetch('http://127.0.0.1:' + port + '/')).status).toBe(403);
      expect((await via('/scope.json')).status).toBe(401);
      const code = await dialog
        .getByRole('textbox', { name: 'One-time pairing code' })
        .inputValue();
      const pair = await via('/pair', {
        headers: { origin, 'content-type': 'application/json' },
        body: { code },
      });
      const paintE2E = process.env.HUANDENG_PRIVATE_PAINT_GUI === '1';
      expect(pair.status).toBe(200);
      const { sessionToken } = JSON.parse(pair.data.toString());
      const header = { authorization: 'Bearer ' + sessionToken };
      const received = await via('/scope.json', { headers: header });
      expect(JSON.parse(received.data.toString())).toMatchObject(scope);
      const preview = await via('/preview.png?' + new URLSearchParams(scope), { headers: header });
      expect(preview.status).toBe(200);
      expect(preview.data.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(await p.locator('body').innerText()).not.toContain(credential);
      await dialog.getByText('Paired devices: 1').waitFor();
      // Reopen dialog so screenshot excludes even a redeemed code.
      await p.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await p.locator('[data-hd-open-tablet-companion]').click();
      await dialog.getByText('Paired devices: 1').waitFor();
      await p.screenshot({
        path: path.join(evidence, 'private-paired.png'),
        animations: 'disabled',
      });
      await dialog.getByRole('button', { name: 'Stop tablet session' }).click();
      await dialog.getByRole('button', { name: 'Start private tablet pairing' }).waitFor();
      if (paintE2E)
        await dialog.getByRole('button', { name: 'Start private tablet pairing' }).click();
      const nextCode = paintE2E
        ? await dialog.getByRole('textbox', { name: 'One-time pairing code' }).inputValue()
        : '';

      if (paintE2E) {
        const tablet = await browser.newPage({
          viewport: { width: 900, height: 1050 },
          hasTouch: true,
          locale: 'en-US',
        });
        tablet.on(
          'response',
          async (r: {
            status(): number;
            url(): string;
            text(): Promise<string>;
            headers(): Record<string, string>;
          }) => {
            if (r.status() >= 400 && /\/paint\//.test(r.url()))
              console.log(
                'paint HTTP',
                r.status(),
                new URL(r.url()).pathname,
                r.headers()['content-type'],
                (await r.text().catch((e) => String(e))).slice(0, 180),
              );
          },
        );
        await tablet.goto(origin);
        await tablet.locator('#pair-code').fill(nextCode);
        await tablet.locator('#pair-submit').click();
        await tablet.locator('#slide-preview').waitFor({ state: 'visible', timeout: 20000 });
        await tablet.getByRole('button', { name: '绘画', exact: true }).click();
        const paintFrame = tablet.frameLocator('iframe[title="同页绘画"]');
        const canvas = paintFrame.locator('.hd-paint-slide-surface');
        await canvas.waitFor({ timeout: 18000 }).catch(async (e: unknown) => {
          throw new Error(
            String(e) +
              ' / ' +
              (await tablet.locator('#painting-workspace [role=status]').innerText()),
          );
        });

        const toolTabs = paintFrame
          .locator('.kl-toolspace .tabrow')
          .first()
          .locator('> .tabrow__tab');
        await toolTabs.nth(7).click();
        await paintFrame.locator('[title="New Layer"]').click();
        await paintFrame.locator('[title="Rename Layer"]').click();
        await paintFrame.locator('input[type="text"]:visible').last().fill('Tablet edits');
        await paintFrame.getByRole('button', { name: 'Rename', exact: true }).click();
        await paintFrame.getByText('Tablet edits', { exact: true }).first().waitFor();
        await toolTabs.first().click();
        const box = await canvas.boundingBox();
        if (!box) throw new Error('The tablet paint canvas is unavailable.');
        const down = (x: number, y: number) =>
          tablet.mouse.move(box.x + x * box.width, box.y + y * box.height, { steps: 5 });
        await down(0.31, 0.51);
        await tablet.mouse.down();
        for (const [x, y] of [
          [0.4, 0.39],
          [0.49, 0.53],
          [0.59, 0.42],
          [0.65, 0.5],
        ])
          await down(x, y);
        await tablet.mouse.up();
        await tablet.screenshot({ path: path.join(evidence, 'paired-paint-tablet.png') });
        await paintFrame
          .getByText(/^(Save to slide|保存到本页)$/u)
          .first()
          .click();
        const saveResponse = tablet.waitForResponse(
          (response: { url(): string; request(): { method(): string } }) =>
            response.url().endsWith('/paint/art') && response.request().method() === 'POST',
          { timeout: 20000 },
        );
        await paintFrame
          .getByRole('button', { name: /^(Save to slide|保存到本页)$/u, exact: true })
          .click();
        const saved = await saveResponse;
        if (!saved.ok())
          throw new Error('Layer save returned ' + saved.status() + ': ' + (await saved.text()));
        await tablet
          .getByText('已保存到同一页。Windows 可继续编辑。', { exact: true })
          .waitFor({ timeout: 35000 });
        const edited = (await client.session()).pages[0];
        expect(edited.data.elements.filter((e) => e.elementType === 'text')).toEqual(
          chosen.data.elements,
        );
        const artwork = edited.data.elements.find((e) => e.elementType === 'image');
        expect(artwork?.elementId).toMatch(/^paint-/u);
        const art = await fetch(
          web.url + '/__pptd/raster-art?' + new URLSearchParams({ pageId: scope.pageId }),
          { headers: { 'x-huandeng-token': localToken } },
        );
        expect(art.status).toBe(200);
        expect(Buffer.from((await art.json()).artwork.psd, 'base64').toString('ascii', 0, 4)).toBe(
          '8BPS',
        );
        await tablet.getByRole('button', { name: '返回圈注' }).click();
        await tablet.getByRole('button', { name: '绘画', exact: true }).click();
        await canvas.waitFor({ timeout: 18000 }).catch(async (e: unknown) => {
          throw new Error(
            String(e) +
              ' / ' +
              (await tablet.locator('#painting-workspace [role=status]').innerText()),
          );
        });
        const reopened = await canvas.evaluate((node: HTMLCanvasElement) => {
          const d = node.getContext('2d')!.getImageData(0, 0, node.width, node.height).data;
          let black = 0;
          for (let i = 0; i < d.length; i += 4)
            if (d[i + 3] > 220 && d[i] < 50 && d[i + 1] < 50 && d[i + 2] < 50) black++;
          return black;
        });
        expect(reopened).toBeGreaterThan(100);
        await tablet.screenshot({ path: path.join(evidence, 'paired-paint-reopened.png') });

        await tablet.getByRole('button', { name: '返回圈注' }).click();
        await tablet.setViewportSize({ width: 390, height: 844 });
        await tablet.getByRole('button', { name: '绘画', exact: true }).click();
        await canvas.waitFor({ timeout: 18000 }).catch(async (e: unknown) => {
          throw new Error(
            String(e) +
              ' / ' +
              (await tablet.locator('#painting-workspace [role=status]').innerText()),
          );
        });
        await expect
          .poll(async () => (await canvas.boundingBox())?.width ?? 0)
          .toBeGreaterThan(310);
        await tablet.screenshot({ path: path.join(evidence, 'paired-paint-phone.png') });
        await tablet.close();

        await p.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        await p.locator('[data-hd-open-paint]').click();
        const desktopCanvas = p
          .frameLocator('[data-hd-inline-paint] iframe')
          .locator('.hd-paint-slide-surface');
        await desktopCanvas.waitFor({ timeout: 18000 }).catch(async (e: unknown) => {
          await p.screenshot({ path: path.join(evidence, 'paired-paint-desktop-debug.png') });
          throw new Error(
            String(e) +
              ' / desktop: ' +
              (await p.locator('[role=alert]').allTextContents()).join('|') +
              ' / paint iframe ' +
              (await p.locator('[data-hd-inline-paint] iframe').count()),
          );
        });

        const desktopTools = p.frameLocator('[data-hd-inline-paint] iframe');
        await desktopTools
          .locator('.kl-toolspace .tabrow')
          .first()
          .locator('> .tabrow__tab')
          .nth(7)
          .click();
        await desktopTools.getByText('Tablet edits', { exact: true }).first().waitFor();
        await desktopTools.getByText('Painting', { exact: true }).first().waitFor();
        await p.screenshot({ path: path.join(evidence, 'paired-paint-desktop.png') });
        await p.locator('[data-hd-inline-paint] .hd-draw-toolbar button').click();
        await p.locator('[data-hd-open-tablet-companion]').click();

        const afterNative = JSON.parse(await fs.readFile(slide, 'utf8'));
        expect(
          afterNative.elements.find((e: { elementId: string }) => e.elementId === 'title'),
        ).toEqual(JSON.parse(native).elements[0]);
      }

      if (paintE2E) await dialog.getByRole('button', { name: 'Stop tablet session' }).click();
      expect((await via('/scope.json', { headers: header })).status).toBe(502);
      if (!paintE2E) expect(await fs.readFile(slide, 'utf8')).toBe(native);
    } finally {
      await browser.close();
      await web.close();
      await new Promise<void>((r) => {
        proxy.close(() => r());
        proxy.closeAllConnections();
      });
    }
  },
  90000,
);
