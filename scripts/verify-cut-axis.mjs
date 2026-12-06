import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const [binary, evidenceParent = os.tmpdir()] = process.argv.slice(2);
if (!binary) throw new Error('Usage: node verify-cut-axis.mjs <exe> [evidence-dir]');
const checkout = fileURLToPath(new URL('../', import.meta.url));
const executablePath = path.resolve(binary);
const desktop = path.resolve(checkout, 'packages/desktop');
const { _electron: electron } = createRequire(path.resolve(checkout, 'packages/core/package.json'))(
  'playwright',
);
const { createProject } = createRequire(path.join(desktop, 'package.json'))('./project.cjs');
const evidence = await fs.mkdtemp(path.join(path.resolve(evidenceParent), 'hd-cut-axis-'));
async function until(read, failure, ms = 6000) {
  const deadline = Date.now() + ms;
  do {
    const value = await read();
    if (value) return value;
    await sleep(50);
  } while (Date.now() < deadline);
  throw new Error(failure);
}

async function fixture(name) {
  for (let i = 0; i < 12; i++) {
    const entry = await createProject(path.join(evidence, `${name}-${i}.pptd`), {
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

let entry;
const metadata = () => path.join(path.dirname(entry), '.huandeng/project.json');
const readGroups = async () =>
  JSON.parse(await fs.readFile(metadata(), 'utf8')).cutSheets?.[0]?.groups ?? [];
const group = async () => (await readGroups())[0];
const report = { executablePath, evidence, cases: {}, errors: [], operations: [] };
let app;
let editor;

async function runCase(name, action) {
  report.cases[name] = { passed: false };
  try {
    entry = await fixture(name);
    await launchEditor(name);
    await action(report.cases[name]);
    report.cases[name].passed = true;
  } catch (error) {
    report.cases[name].error = String(error.stack ?? error);
    await editor?.screenshot({ path: path.join(evidence, `${name}-failure.png`) }).catch(() => {});
  } finally {
    await app?.close().catch(() => {});
    app = undefined;
    editor = undefined;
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
    }
  } finally {
    release();
    if (intercepted) await continued;
    await editor.unrouteAll({ behavior: 'wait' });
  }
  await until(expectedSaved, 'Expected all four keyboard inputs to persist');
  await until(
    async () => (await editor.locator('[data-hd-cut-desk]').getAttribute('aria-busy')) === 'false',
    'Cut stayed busy',
  );
  return during;
}

async function launchEditor(name) {
  const profile = path.join(evidence, `${name}-profile`);
  await fs.mkdir(profile);
  await fs.writeFile(path.join(profile, 'preferences.json'), JSON.stringify({ uiLocale: 'en' }));
  const env = {
    ...process.env,
    HUANDENG_DESKTOP_DATA_DIR: profile,
    HUANDENG_RUNTIME_DIR: path.join(evidence, `${name}-runtime`),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.HUANDENG_DEV_SERVER;
  delete env.HUANDENG_URL;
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
  editor.setDefaultTimeout(5000);
  editor.on('pageerror', (error) => report.errors.push(error.message));
  editor.on('request', (request) => {
    if (request.url().endsWith('/__pptd/transactions') && request.method() === 'POST') {
      report.operations.push(request.postDataJSON().operations?.map((op) => op.op));
    }
  });
  await editor.locator('[data-hd-workbench-mode="cut"]').click();
}

const axis = () => editor.locator('[data-hd-cut-axis]');
const cards = () => axis().locator('[data-hd-cut-entry]');
const active = () => axis().locator('[data-hd-cut-entry][aria-pressed="true"]');
const identity = (node) => node.getAttribute('data-hd-cut-entry');
const isFocused = (node) => node.evaluate((element) => element === document.activeElement);
const journal = () => editor.locator('[data-hd-cut-desk]').getAttribute('aria-busy');

async function addShape(count = 1) {
  const existing = (await readGroups()).length;
  for (let index = 1; index <= count; index++) {
    await editor.locator('[data-hd-cut-add]').click();
    await editor.locator('[data-hd-cut-preset="shape"]').click();
    await until(
      async () => (await readGroups()).length === existing + index && (await journal()) === 'false',
      'Shape not saved',
    );
  }
}

async function heldNavigation(result, source) {
  await addShape();
  await cards().first().click();
  const first = await identity(cards().first());
  const second = await identity(cards().nth(1));
  await until(async () => (await identity(active())) === first, 'First occurrence not selected');
  const x = (await group()).layers[0].element.bounds[0];
  result.expected = Math.round((x + 0.02) * 1000) / 1000;
  const movement = await slowKeyBurst(
    '[data-hd-cut-move]',
    'ArrowRight',
    async () => (await group()).layers[0].element.bounds[0] === result.expected,
    async () => {
      if (source === 'axis') {
        await cards().first().focus();
        for (const key of ['ArrowRight', 'End', 'Home', 'ArrowRight'])
          await editor.keyboard.press(key);
      } else {
        await editor.locator('[data-hd-cut-preview]').focus();
        await editor.keyboard.press('PageDown');
      }
      result.during = {
        occurrence: await identity(active()),
        moveHandles: await editor.locator('[data-hd-cut-move]').count(),
        busy: await journal(),
      };
      assert.deepEqual(result.during, { occurrence: first, moveHandles: 1, busy: 'true' });
    },
  );
  assert.deepEqual(movement, { focus: true, handles: 1 });
  result.actual = (await group()).layers[0].element.bounds[0];
  await until(
    async () => (await identity(active())) === second,
    'Queued destination did not activate after save',
  );
  result.after = await identity(active());
  if (source === 'axis')
    await until(() => isFocused(cards().nth(1)), 'Destination axis card was not focused');
}

await runCase('axisKeyboard', (result) => heldNavigation(result, 'axis'));
await runCase('previewPageDown', (result) => heldNavigation(result, 'preview'));

await runCase('compactTimeline', async (result) => {
  const window = await app.browserWindow(editor);
  await window.evaluate((win) => win.setContentSize(1040, 680));
  await until(() => editor.evaluate(() => innerWidth === 1040), 'Desktop width did not update');
  await addShape(5);
  const tracks = () => axis().locator('[data-hd-cut-track]');
  const names = () => tracks().evaluateAll((rows) => rows.map((row) => row.getAttribute('title')));
  result.trackNames = await names();
  assert.deepEqual(result.trackNames, ['Shape', 'Shape 2', 'Shape 3', 'Shape 4', 'Shape 5']);
  const thumbnails = axis().locator('[data-hd-cut-thumbnail] [data-osd-canvas] [data-pptd-page]');
  await until(
    async () => (await thumbnails.count()) === 3,
    'Expected three real page thumbnail canvases',
  );
  result.thumbnails = await thumbnails.evaluateAll((nodes) =>
    nodes.map((element) => {
      const box = element.getBoundingClientRect();
      return {
        canvas: [element.offsetWidth, element.offsetHeight],
        visible: [box.width, box.height],
      };
    }),
  );
  assert.ok(
    result.thumbnails.every(({ canvas, visible }) =>
      [...canvas, ...visible].every((value) => value > 0),
    ),
  );
  const resize = editor.locator('[data-hd-cut-resize]');
  const layout = async () => ({
    axis: (await axis().boundingBox()).height,
    preview: (await editor.locator('[data-hd-cut-preview]').boundingBox()).height,
  });
  result.before = await layout();
  await resize.focus();
  for (let index = 0; index < 4; index++) await editor.keyboard.press('ArrowUp');
  await until(
    async () => (await layout()).axis > result.before.axis,
    'Resize control did not expose more timeline',
  );
  result.keyboard = await layout();
  await resize.press('Home');
  const narrow = await layout();
  const grip = await resize.boundingBox();
  assert.ok(grip);
  await editor.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await editor.mouse.down();
  await editor.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 - 130, { steps: 8 });
  await editor.mouse.up();
  await until(
    async () => (await layout()).axis > narrow.axis,
    'Pointer drag did not enlarge the timeline',
  );
  result.after = await layout();
  assert.ok(result.after.preview >= 100, 'Growing timeline squeezed out the canvas');
  await editor.screenshot({ path: path.join(evidence, 'timeline-1040.png') });
  await tracks().nth(1).click();
  const title = editor.getByLabel('Track name', { exact: true });
  await title.fill('Sample legend');
  await title.press('Enter');
  await until(
    async () => (await readGroups())[1].title === 'Sample legend' && (await journal()) === 'false',
    'The custom track name was not saved',
  );
  await addShape();
  result.customTrackNames = await names();
  assert.deepEqual(result.customTrackNames, [
    'Shape',
    'Sample legend',
    'Shape 3',
    'Shape 4',
    'Shape 5',
    'Shape 2',
  ]);
});

await runCase('scopeAndMembership', async (result) => {
  await addShape();
  const scopeContainer = axis().locator('[data-hd-cut-scope]');
  const scope = axis().locator('select[data-hd-cut-scope], [data-hd-cut-scope] select').first();
  assert.equal(await scopeContainer.count(), 1);
  assert.equal(await editor.locator('[data-hd-cut-scope]').count(), 1);
  await scope.selectOption('range');
  await until(
    async () => (await group()).scope.kind === 'range' && (await journal()) === 'false',
    'Range not saved',
  );
  const first = axis().getByLabel('First track page', { exact: true });
  const last = axis().getByLabel('Last track page', { exact: true });
  assert.ok(await first.isVisible());
  assert.ok(await last.isVisible());
  const end = axis().locator('[data-hd-cut-trim="end"]');
  const from = await end.boundingBox();
  const to = await cards().nth(1).boundingBox();
  assert.ok(from && to);
  await editor.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await editor.mouse.down();
  await editor.mouse.move(to.x + to.width - 4, from.y + from.height / 2, { steps: 6 });
  await editor.mouse.up();
  await until(
    async () =>
      (await group()).scope.to === `main:${await identity(cards().nth(1))}` &&
      (await journal()) === 'false',
    'Trim drag did not persist exact end occurrence',
  );
  await scope.selectOption('pages');
  await until(
    async () => (await group()).scope.kind === 'pages' && (await journal()) === 'false',
    'Selected pages mode not saved',
  );
  const before = (await group()).scope;
  const membership = axis().locator('[data-hd-cut-cell] button[data-hd-cut-membership]').nth(1);
  const occurrence = await identity(cards().nth(1));
  await membership.click();
  await until(
    async () =>
      JSON.stringify((await group()).scope) !== JSON.stringify(before) &&
      (await journal()) === 'false',
    'Cell did not toggle saved membership',
  );
  const after = (await group()).scope;
  const memberIds = (value) => Object.values(value).find(Array.isArray) ?? [];
  const delta = [
    ...memberIds(before).filter((id) => !memberIds(after).includes(id)),
    ...memberIds(after).filter((id) => !memberIds(before).includes(id)),
  ];
  result.delta = delta;
  assert.deepEqual(delta, [`main:${occurrence}`]);
  await cards().nth(2).click();
  await until(
    async () => (await identity(active())) === (await identity(cards().nth(2))),
    'Page header stopped navigating in Selected pages mode',
  );
});

await runCase('sourceHistory', async () => {
  await addShape();
  const trigger = editor.locator('[data-hd-slide-history-trigger]').filter({ visible: true });
  const workspace = await editor.locator('[data-hd-cut-desk]').elementHandle();
  const position = await identity(active());
  const selection = editor.locator('[data-hd-cut-track][aria-pressed="true"]');
  const track = await selection.textContent();
  const child = editor.locator('[data-hd-cut-layer][aria-pressed="true"]');
  const layer = await child.getAttribute('data-hd-cut-layer');
  await trigger.click();
  const dialog = editor.locator('[data-hd-cut-history]').filter({ visible: true });
  await dialog.waitFor();
  assert.ok(workspace && (await workspace.evaluate((node) => node.isConnected)));
  await editor.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await until(() => isFocused(trigger), 'Source history did not restore trigger focus');
  assert.ok(await workspace.evaluate((node) => node.isConnected));
  assert.equal(await identity(active()), position);
  assert.equal(await selection.textContent(), track);
  assert.equal(await child.getAttribute('data-hd-cut-layer'), layer);
});

report.passed = Object.values(report.cases).every((test) => test.passed) && !report.errors.length;
await fs.writeFile(path.join(evidence, 'result.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.passed ? 0 : 1;
