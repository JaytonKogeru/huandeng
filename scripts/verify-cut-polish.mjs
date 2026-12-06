import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const [binary, checkout, evidenceParent = os.tmpdir()] = process.argv.slice(2);
if (!binary || !checkout)
  throw new Error('Usage: node verify-cut-polish.mjs <exe> <checkout> [evidence-dir]');
const executablePath = path.resolve(binary);
const desktop = path.resolve(checkout, 'packages/desktop');
const { _electron: electron } = createRequire(path.resolve(checkout, 'packages/core/package.json'))(
  'playwright',
);
const { createProject } = createRequire(path.join(desktop, 'package.json'))('./project.cjs');
const evidence = await fs.mkdtemp(path.join(path.resolve(evidenceParent), 'hd-cut-polish-'));
const profile = path.join(evidence, 'profile');
await fs.mkdir(profile);
await fs.writeFile(path.join(profile, 'preferences.json'), JSON.stringify({ uiLocale: 'en' }));
const env = {
  ...process.env,
  HUANDENG_DESKTOP_DATA_DIR: profile,
  HUANDENG_RUNTIME_DIR: path.join(evidence, 'runtime'),
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.HUANDENG_DEV_SERVER;
delete env.HUANDENG_URL;

async function until(read, failure, ms = 6000) {
  const deadline = Date.now() + ms;
  do {
    const value = await read();
    if (value) return value;
    await sleep(50);
  } while (Date.now() < deadline);
  throw new Error(failure);
}

async function fixture() {
  for (let i = 0; i < 12; i++) {
    const entry = await createProject(path.join(evidence, `Synthetic ${i}.pptd`), {
      template: 'guide',
      locale: 'en',
    });
    let root = await fs.realpath(path.dirname(entry));
    if (process.platform === 'win32') root = root.toLowerCase();
    const hash = createHash('sha256').update(root).digest('hex');
    const port = 20000 + (parseInt(hash.slice(0, 8), 16) % 40000);
    const free = await new Promise((resolve) => {
      const server = createServer();
      server.once('error', () => resolve(false));
      server.listen({ host: '127.0.0.1', port, exclusive: true }, () =>
        server.close(() => resolve(true)),
      );
    });
    if (free) return entry;
  }
  throw new Error('No writer lock port for a synthetic project.');
}

const entry = await fixture();
const metadata = path.join(path.dirname(entry), '.huandeng/project.json');
const readGroups = async () =>
  JSON.parse(await fs.readFile(metadata, 'utf8')).cutSheets?.[0]?.groups ?? [];
const group = async () => (await readGroups())[0];
const report = { executablePath, evidence, cases: {}, errors: [], operations: [] };
let app;
let editor;

async function runCase(name, action) {
  report.cases[name] = { passed: false };
  try {
    await until(
      async () =>
        (await editor.locator('[data-hd-cut-desk]').getAttribute('aria-busy')) === 'false',
      'A previous operation is still saving before ' + name,
    );
    await action(report.cases[name]);
    report.cases[name].passed = true;
  } catch (error) {
    report.cases[name].error = String(error.stack ?? error);
  } finally {
    await fs.writeFile(path.join(evidence, 'checkpoint.json'), JSON.stringify(report, null, 2));
  }
}

async function slowKeyBurst(selector, key, expectedSaved, whileHeld) {
  let intercepted = false;
  let release;
  let finishedHold;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const continued = new Promise((resolve) => {
    finishedHold = resolve;
  });
  async function holdFirst(route) {
    if (
      !intercepted &&
      route
        .request()
        .postDataJSON()
        .operations?.some((op) => op.op === 'cut.replace')
    ) {
      intercepted = true;
      await gate;
      try {
        return await route.continue();
      } finally {
        finishedHold();
      }
    }
    await route.continue();
  }
  const pattern = '**/__pptd/transactions';
  await editor.route(pattern, holdFirst);
  const handle = editor.locator(selector);
  const isFocused = () => editor.evaluate((sel) => document.activeElement?.matches(sel), selector);
  let during;
  try {
    await handle.focus();
    assert.ok(await isFocused(), 'Handle did not receive initial focus');
    await editor.keyboard.down(key);
    await until(() => intercepted, 'No actual Cut replace request to hold');
    for (let i = 0; i < 3; i++) await editor.keyboard.down(key);
    await editor.keyboard.up(key);
    during = { focus: await isFocused(), handles: await handle.count() };
    if (whileHeld) {
      await whileHeld();
      await handle.focus();
      assert.ok(await isFocused(), 'Move handle could not be refocused before save resumed');
    }
  } finally {
    release();
    if (intercepted) await continued;
    await editor.unrouteAll({ behavior: 'wait' });
  }
  let saved = false;
  try {
    await until(expectedSaved, 'Expected all four keyboard inputs', 3500);
    saved = true;
  } catch {}
  await until(
    async () => (await editor.locator('[data-hd-cut-desk]').getAttribute('aria-busy')) === 'false',
    'Cut stayed busy',
  );
  return { ...during, afterFocus: await isFocused(), saved };
}

async function launchEditor() {
  app = await electron.launch({
    executablePath,
    args: [
      ...(path.basename(executablePath).toLowerCase() === 'electron.exe' ? [desktop] : []),
      '--entry',
      entry,
    ],
    cwd: evidence,
    env,
  });
  editor = await until(
    () =>
      app
        .context()
        .pages()
        .find((page) => new URL(page.url(), 'http://localhost').pathname === '/huandeng'),
    'Missing Editor',
    15000,
  );
  app.context().on('dialog', (dialog) => {
    // Electron can resolve its native beforeunload dialog before Chromium acknowledges it.
    void dialog.accept().catch(() => {});
  });
  editor.setDefaultTimeout(5000);
  editor.on('pageerror', (error) => report.errors.push(error.message));
  editor.on('request', (request) => {
    if (request.url().endsWith('/__pptd/transactions') && request.method() === 'POST') {
      report.operations.push(request.postDataJSON().operations?.map((op) => op.op));
    }
  });
  await editor.locator('[data-hd-workbench-mode="cut"]').click();
}

try {
  await launchEditor();
  await editor.locator('[data-hd-cut-add]').click();
  await editor.locator('[data-hd-cut-preset="shape"]').click();
  const base = await until(group, 'Synthetic shape track did not save');
  const cards = await editor
    .locator('[data-hd-cut-entry]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-hd-cut-entry')));
  assert.equal(cards.length, 3);
  await runCase('move', async (result) => {
    const firstCard = editor.locator('[data-hd-cut-entry]').first();
    await firstCard.click();
    const activeCard = editor.locator('[data-hd-cut-entry][aria-pressed="true"]');
    await until(
      async () => (await activeCard.getAttribute('data-hd-cut-entry')) === cards[0],
      'First sequence occurrence was not selected',
    );
    const x = base.layers[0].element.bounds[0];
    result.expected = x + 0.02;
    Object.assign(
      result,
      await slowKeyBurst(
        '[data-hd-cut-move]',
        'ArrowRight',
        async () =>
          Math.abs((await group()).layers[0].element.bounds[0] - result.expected) < 0.00001,
        async () => {
          await firstCard.focus();
          assert.ok(await firstCard.evaluate((node) => node === document.activeElement));
          await editor.keyboard.press('ArrowRight');
          result.axisDuringSave = {
            active: await activeCard.getAttribute('data-hd-cut-entry'),
            focus: await firstCard.evaluate((node) => node === document.activeElement),
            moveHandles: await editor.locator('[data-hd-cut-move]').count(),
          };
          assert.deepEqual(
            result.axisDuringSave,
            { active: cards[0], focus: true, moveHandles: 1 },
            'Axis ArrowRight changed occurrence or focus during held save',
          );
        },
      ),
    );
    result.actual = (await group()).layers[0].element.bounds[0];
    assert.ok(result.focus && result.saved, 'Move lost focus or keys during held save');
    const nextCard = editor.locator('[data-hd-cut-entry]').nth(1);
    await until(
      async () =>
        (await nextCard.getAttribute('aria-pressed')) === 'true' &&
        (await nextCard.evaluate((node) => node === document.activeElement)),
      'Deferred axis key did not select and focus the next page',
    );
    await firstCard.click();
  });
  await runCase('trim', async (result) => {
    result.start = await editor.locator('[data-hd-cut-trim="end"]').boundingBox();
    result.expected = `main:${cards[0]}`;
    Object.assign(
      result,
      await slowKeyBurst(
        '[data-hd-cut-trim="end"]',
        'ArrowLeft',
        async () => (await group()).scope?.to === result.expected,
      ),
    );
    result.actual = (await group()).scope?.to;
    result.end = await editor.locator('[data-hd-cut-trim="end"]').boundingBox();
    assert.ok(
      result.focus && result.afterFocus && result.saved,
      'Trim lost focus or keys during held save',
    );
    assert.ok(
      result.start && result.end && result.end.x < result.start.x,
      'End handle stayed in its original column',
    );
  });
  await runCase('twoGeometryControls', async (result) => {
    const x = (await group()).layers[0].element.bounds[0];
    const to = 'main:' + cards[1];
    assert.equal((await group()).scope?.to, 'main:' + cards[0]);
    const trim = editor.locator('[data-hd-cut-trim="end"]');
    const accepted = async () => {
      const current = await group();
      return (
        Math.abs(current.layers[0].element.bounds[0] - (x - 0.02)) < 0.00001 &&
        current.scope?.to === to
      );
    };
    Object.assign(
      result,
      await slowKeyBurst('[data-hd-cut-move]', 'ArrowLeft', accepted, async () => {
        await trim.focus();
        assert.ok(await trim.evaluate((node) => node === document.activeElement));
        await editor.keyboard.press('ArrowRight');
      }),
    );
    result.x = (await group()).layers[0].element.bounds[0];
    result.end = (await group()).scope?.to;
    assert.ok(result.saved, 'An edit from one geometry control discarded an edit from another');
  });
  await runCase('pointerNavigationAfterSave', async (result) => {
    const first = editor.locator('[data-hd-cut-entry]').first();
    const second = editor.locator('[data-hd-cut-entry]').nth(1);
    await first.click();
    const x = (await group()).layers[0].element.bounds[0];
    Object.assign(
      result,
      await slowKeyBurst(
        '[data-hd-cut-move]',
        'ArrowRight',
        async () => {
          const current = await group();
          return (
            Math.abs(current.layers[0].element.bounds[0] - (x + 0.02)) < 0.00001 &&
            (await second.getAttribute('aria-pressed')) === 'true'
          );
        },
        async () => {
          await second.click();
          assert.equal(await first.getAttribute('aria-pressed'), 'true');
        },
      ),
    );
    result.x = (await group()).layers[0].element.bounds[0];
    result.selected = await second.getAttribute('aria-pressed');
    result.nextCardFocused = await second.evaluate((node) => document.activeElement === node);
    assert.ok(
      result.saved && result.nextCardFocused,
      'The click was lost or moved before all saves finished',
    );
  });
  await runCase('color', async (result) => {
    const color = editor.locator('[data-hd-cut-color]');
    await color.focus();
    await color.fill('#7029ba');
    try {
      await until(
        async () => (await group()).layers[0].element.fill?.color === '#7029ba',
        'Color was not saved before moving focus',
        2000,
      );
    } finally {
      result.color = (await group()).layers[0].element.fill?.color;
      result.focus = await color.evaluate((node) => node === document.activeElement);
      await color.press('Tab');
      await until(
        async () => (await group()).layers[0].element.fill?.color === '#7029ba',
        'Color did not save even after Tab',
      );
    }
  });
  await runCase('scopeGeometry', async (result) => {
    const [first, second] = cards;
    const card = (id) => editor.locator('[data-hd-cut-entry="' + id + '"]');
    const changeScope = (scope) =>
      editor.locator('[data-hd-cut-edit-scope="' + scope + '"]').click();
    const readX = async () => (await group()).layers[0].element.bounds[0];
    const readPageX = async () => {
      const current = await group();
      return current.overrides?.find((entry) => entry.occurrenceId === 'main:' + second)?.layers[
        current.layers[0].id
      ]?.bounds?.x;
    };
    const untilIdle = () =>
      until(
        async () =>
          (await editor.locator('[data-hd-cut-desk]').getAttribute('aria-busy')) === 'false',
        'Geometry controls did not return to idle',
      );
    const setX = async (scope, value, read) => {
      await changeScope(scope);
      const x = editor.locator('[data-hd-cut-geometry="x"]');
      await x.fill(String(value * 100));
      await x.press('Enter');
      await until(async () => (await read()) === value, 'Geometry edit did not save');
      await untilIdle();
    };

    await card(first).click();
    await setX('shared', 0.42, readX);
    await card(second).click();
    await setX('page', 0.62, readPageX);
    await changeScope('shared');
    result.sharedBefore = await readX();
    result.pageBefore = await readPageX();
    const shadow = editor.locator('[data-hd-cut-move][data-hd-cut-shadow]');
    await shadow.waitFor();
    const { id: groupId, layers } = await group();
    const elementId = `hd-cut:${groupId.length}:${groupId}:${layers[0].id}`;
    const visual = editor.locator(
      `[data-hd-cut-preview] [data-hd-element-id=${JSON.stringify(elementId)}]`,
    );
    const measureX = (node) =>
      node.evaluate(
        (element) =>
          Number.parseFloat(element.style.left) /
          Number.parseFloat(element.closest('[data-osd-canvas]').style.width),
      );
    assert.ok(Math.abs((await measureX(shadow)) - 0.42) < 0.00001);
    assert.ok(Math.abs((await measureX(visual)) - 0.62) < 0.00001);
    await shadow.press('ArrowRight');
    await until(async () => (await readX()) === 0.425, 'Shared reference move did not save');
    await untilIdle();
    result.sharedAfter = await readX();
    assert.equal(result.sharedAfter, 0.425, 'A local position overwrote the shared position');
    assert.ok(Math.abs((await measureX(visual)) - 0.62) < 0.00001);
    assert.equal(await readPageX(), 0.62);
    await editor.locator('[data-hd-cut-position-override]').waitFor();
    await editor.screenshot({ path: path.join(evidence, 'scope-geometry-warning.png') });

    await setX('shared', 0.43, readX);
    assert.equal(await readPageX(), 0.62);
    await changeScope('page');
    const pageMove = await slowKeyBurst(
      '[data-hd-cut-move]',
      'ArrowRight',
      async () => (await readPageX()) === 0.64,
    );
    assert.ok(pageMove.saved && pageMove.afterFocus);
    assert.equal(await readX(), 0.43);

    await card(first).click();
    await changeScope('shared');
    const sharedMove = await slowKeyBurst(
      '[data-hd-cut-move]',
      'ArrowRight',
      async () => (await readX()) === 0.45,
    );
    assert.ok(sharedMove.saved && sharedMove.afterFocus);
    assert.equal(await readPageX(), 0.64);
    result.finalShared = await readX();
    result.finalPage = await readPageX();

    await card(second).click();
    await setX('page', 0.45, readPageX);
    await changeScope('shared');
    assert.equal(
      await shadow.count(),
      1,
      'An explicit equal-value override still owns the position',
    );
    assert.equal(await readPageX(), await readX());
  });
  await runCase('removeAndUndo', async (result) => {
    const before = await group();
    const button = editor.locator('[data-hd-cut-remove-layer]');
    result.label = (await button.textContent()).trim();
    assert.equal(result.label, 'Remove track');

    const mutation = (url) => url.endsWith('/__pptd/transactions');
    const removed = editor.waitForResponse(
      (response) => mutation(response.url()) && response.request().method() === 'POST',
    );
    await button.click();
    const removal = await (await removed).json();
    assert.ok(removal.operationId, 'Missing removal transaction receipt');
    await until(async () => !(await group()), 'Removal did not remove the track');
    const historyStart = report.operations.length;
    const undoRequest = editor.waitForRequest(
      (request) => request.url().endsWith('/__pptd/undo') && request.method() === 'POST',
      { timeout: 3000 },
    );
    const undo = editor.locator('[data-hd-cut-removal-undo]');
    // Check the affordance before starting an asynchronous request wait on baseline.
    await undo.waitFor({ state: 'visible', timeout: 2000 }).catch(async (error) => {
      await undoRequest.catch(() => {});
      throw error;
    });
    await undo.click();
    result.undoTarget = (await undoRequest).postDataJSON().operationId;
    assert.equal(
      result.undoTarget,
      removal.operationId,
      'Local Undo targeted a different operation',
    );
    const restored = await until(group, 'Local Undo did not restore the track');
    assert.deepEqual(restored, before);
    assert.deepEqual(
      report.operations.slice(historyStart),
      [],
      'Undo also replaced unrelated tracks',
    );
    await until(
      async () =>
        (await editor.locator('[data-hd-cut-desk]').getAttribute('aria-busy')) === 'false',
      'Cut stayed busy after Undo',
    );
    if (!(await button.count())) await editor.locator('[data-hd-cut-track]').first().click();
    await button.click();
    await until(async () => !(await group()), 'Second removal did not remove the track');
    await undo.waitFor();
    await editor.locator('[data-hd-cut-add]').click();
    await editor.locator('[data-hd-cut-preset="shape"]').click();
    const different = await until(group, 'Unrelated track creation did not save');
    assert.notEqual(different.id, before.id);
    await undo.waitFor({ state: 'hidden' });
  });

  await runCase('failedSave', async (result) => {
    const before = await fs.readFile(metadata);
    const endpoint = '**/__pptd/transactions';
    let refused = false;
    const failure = async (route) => {
      if (
        route
          .request()
          .postDataJSON()
          .operations?.some((op) => op.op === 'cut.replace')
      ) {
        refused = true;
        await route.fulfill({
          status: 409,
          json: {
            ok: false,
            error: {
              code: 'REVISION_CONFLICT',
              message: 'Synthetic conflicting edit. Refresh and retry.',
            },
          },
        });
      } else {
        await route.continue();
      }
    };
    await editor.route(endpoint, failure);
    try {
      const geometry = editor.locator('[data-hd-cut-geometry=x]');
      await geometry.fill('21');
      await geometry.press('Enter');
      const alert = editor.locator('[data-hd-cut-draft]');
      await alert.waitFor({ state: 'visible', timeout: 2500 });
      result.message = await alert.textContent();
      assert.match(result.message, /Unsaved track draft/);
      assert.equal(refused, true, 'Test did not reject a real track mutation');
      assert.deepEqual(await fs.readFile(metadata), before, 'Refused edit reached the disk');
      assert.equal(await geometry.inputValue(), '21', 'The locally edited position is retained');
      assert.ok(
        await editor.locator('[data-hd-export]').isDisabled(),
        'No export while track draft is pending',
      );
      await editor.screenshot({ path: path.join(evidence, 'failed-save.png') });
    } finally {
      await editor.unroute(endpoint, failure);
    }
    await editor.evaluate(() => {
      window.cutReloadProbe = true;
      // Simulate an explicit choice to reload this disposable tab, independently of Electron's native prompt.
      window.addEventListener('beforeunload', (event) => event.stopImmediatePropagation(), {
        capture: true,
        once: true,
      });
    });
    await app.evaluate(({ webContents }, url) => {
      const tab = webContents.getAllWebContents().find((item) => item.getURL() === url);
      if (!tab) throw new Error('Disposable test tab disappeared');
      tab.once('will-prevent-unload', (event) => event.preventDefault());
    }, editor.url());
    await editor.reload({ waitUntil: 'domcontentloaded', timeout: 12000 });
    assert.equal(await editor.evaluate(() => window.cutReloadProbe), undefined);
    await editor.locator('[data-hd-cut-draft]').waitFor();
    await editor.locator('[data-hd-cut-track]').first().click();
    assert.equal(await editor.locator('[data-hd-cut-geometry=x]').inputValue(), '21');
    assert.equal(await editor.locator('[data-hd-export]').isDisabled(), true);
    result.restoredAfterReload = true;
    await editor.locator('[data-hd-cut-retry]').click();
    await editor.locator('[data-hd-cut-draft]').waitFor({ state: 'hidden' });
    await until(
      async () => (await group()).layers[0].element.bounds[0] === 0.21,
      'Retried position did not reach the project',
    );
    result.recovered = true;
  });
  await runCase('pointerReleaseDoesNotSnapBack', async (result) => {
    const handle = editor.locator('[data-hd-cut-move]');
    const before = await handle.evaluate((node) => node.style.top);
    const box = await handle.boundingBox();
    assert.ok(box);
    const endpoint = '**/__pptd/transactions';
    let release;
    const held = new Promise((resolve) => {
      release = resolve;
    });
    let intercepted = false;
    await editor.route(endpoint, async (route) => {
      if (route.request().postDataJSON().operations?.[0]?.op === 'cut.replace') {
        intercepted = true;
        await held;
      }
      await route.continue();
    });
    try {
      await editor.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await editor.mouse.down();
      await editor.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 24, { steps: 3 });
      const moved = await handle.evaluate((node) => node.style.top);
      assert.notEqual(moved, before);
      await editor.mouse.up();
      await until(() => intercepted, 'Pointer-up did not start a track save');
      await editor.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      assert.equal(await handle.evaluate((node) => node.style.top), moved);
      result.before = before;
      result.atRelease = moved;
    } finally {
      release();
      await editor.unrouteAll({ behavior: 'wait' });
    }
    await until(
      async () =>
        (await editor.locator('[data-hd-cut-desk]').getAttribute('aria-busy')) === 'false',
      'Pointer save never finished',
    );
    assert.equal(await handle.evaluate((node) => node.style.top), result.atRelease);
  });
  await runCase('twoWritersAndRetainedCopy', async (result) => {
    const endpoint = '**/__pptd/transactions';
    let changed = false;
    const inject = async (route) => {
      const request = route.request().postDataJSON();
      if (changed || request.operations?.[0]?.op !== 'cut.replace') return route.continue();
      changed = true;
      const saved = await readGroups();
      const external = structuredClone(request);
      external.requestId = crypto.randomUUID();
      external.actor = 'synthetic-second-editor';
      delete external.originClientId;
      external.operations[0].sheet.groups = saved.map((track, i) =>
        i ? track : { ...track, title: 'Other editor title' },
      );
      const written = await route.fetch({ postData: external });
      assert.equal(written.ok(), true, await written.text());
      await route.continue();
    };
    await editor.route(endpoint, inject);
    try {
      const x = editor.locator('[data-hd-cut-geometry=x]');
      await x.fill('37');
      await x.press('Enter');
      const rescue = editor.locator('[data-hd-cut-draft]');
      await rescue.waitFor();
      await editor.locator('[data-hd-cut-save-copy]').waitFor();
      assert.equal(await x.inputValue(), '37');
      assert.equal((await group()).title, 'Other editor title');
      assert.equal((await group()).layers[0].element.bounds[0], 0.21);
      await editor.evaluate(() => window.huandengDesktop.setLocale('zh-CN'));
      await editor.getByRole('button', { name: '另存为新轨道' }).waitFor();
      await rescue.getByText(/也有修改/).waitFor();
      await editor.screenshot({ path: path.join(evidence, 'concurrent-draft-zh.png') });
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].setSize(1040, 700),
      );
      await editor.evaluate(() => window.huandengDesktop.setTheme('dark'));
      await editor.getByRole('button', { name: '另存为新轨道' }).waitFor();
      await editor.screenshot({ path: path.join(evidence, 'concurrent-draft-1040-zh-dark.png') });
      await editor.evaluate(() => window.huandengDesktop.setTheme('light'));
      await editor.locator('[data-hd-cut-save-copy]').click();
      await rescue.waitFor({ state: 'hidden' });
      const saved = await until(async () => {
        const tracks = await readGroups();
        return tracks.length === 2 && tracks;
      }, 'A second track was not committed');
      assert.equal(saved[0].title, 'Other editor title');
      assert.equal(saved[0].layers[0].element.bounds[0], 0.21);
      assert.equal(saved[1].layers[0].element.bounds[0], 0.37);
      assert.notEqual(saved[0].id, saved[1].id);
      result.titles = saved.map((track) => track.title);
      await editor.evaluate(() => window.huandengDesktop.setLocale('en'));
    } finally {
      await editor.unroute(endpoint, inject);
    }
  });

  await runCase('lostReceipt', async (result) => {
    const endpoint = '**/__pptd/transactions';
    const ids = [];
    await editor.route(endpoint, async (route) => {
      const request = route.request().postDataJSON();
      if (request.operations?.[0]?.op !== 'cut.replace') return route.continue();
      ids.push(request.requestId);
      if (ids.length > 1) return route.continue();
      const accepted = await route.fetch();
      assert.ok(accepted.ok(), await accepted.text());
      await route.fulfill({
        status: 503,
        json: {
          ok: false,
          error: { code: 'SERVICE_UNAVAILABLE', message: 'Synthetic acknowledgement interrupted.' },
        },
      });
    });
    try {
      const x = editor.locator('[data-hd-cut-geometry=x]');
      await x.fill('43');
      await x.press('Enter');
      await editor.locator('[data-hd-cut-draft]').waitFor();
      await editor.locator('[data-hd-cut-retry]').click();
      await editor.locator('[data-hd-cut-draft]').waitFor({ state: 'hidden' });
      await until(
        async () =>
          ids.length === 2 &&
          (await editor.locator('[data-hd-cut-desk]').getAttribute('aria-busy')) === 'false',
        'Wait for the acknowledgement',
      );
      assert.equal(ids.length, 2);
      assert.equal(ids[0], ids[1]);
      result.sameRequest = true;
      const saved = await readGroups();
      assert.equal(saved.length, 2);
      assert.equal(saved[1].layers[0].element.bounds[0], 0.43);
    } finally {
      await editor.unroute(endpoint);
    }
  });

  await runCase('localizedLabelsAndLimit', async (result) => {
    const template = await group();
    const fixtureMetadata = JSON.parse(await fs.readFile(metadata, 'utf8'));
    await app.close();
    app = undefined;
    // Model a user file where an anchor was deleted, using only this disposable fixture.
    fixtureMetadata.cutSheets[0].groups = Array.from({ length: 40 }, (_, index) => ({
      ...template,
      id: `review-track-${index}`,
      title: index === 0 ? '样本 $&' : `轨道 ${index}`,
      scope:
        index === 0
          ? { kind: 'range', from: `main:${cards[0]}`, to: 'main:retired-demo' }
          : { kind: 'all' },
      layers: template.layers.map((layer) => ({ ...layer, hidden: true })),
    }));
    await fs.writeFile(metadata, JSON.stringify(fixtureMetadata, null, 2));
    const preferenceFile = path.join(profile, 'preferences.json');
    const preferences = JSON.parse(await fs.readFile(preferenceFile, 'utf8'));
    await fs.writeFile(preferenceFile, JSON.stringify({ ...preferences, uiLocale: 'zh-CN' }));
    await launchEditor();
    const notice = editor.locator('[data-hd-cut-notice][role="status"]');
    await notice.waitFor();
    result.warning = await notice.textContent();
    assert.equal(result.warning, '轨道「样本 $&」的一个范围端点已不在当前页序。请重新选择端点。');
    assert.equal(await editor.locator('[data-hd-cut-limit]').textContent(), '上限 40 轨');
    assert.equal(await editor.locator('[data-hd-cut-add]').isDisabled(), true);
    await editor.screenshot({ path: path.join(evidence, 'localized-limit.png') });
  });
} catch (error) {
  report.errors.push(String(error.stack ?? error));
} finally {
  await app?.close().catch(() => {});
  report.passed =
    Object.keys(report.cases).length === 12 &&
    Object.values(report.cases).every((result) => result.passed) &&
    report.errors.length === 0;
  await fs.writeFile(path.join(evidence, 'result.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = report.passed ? 0 : 1;
}
