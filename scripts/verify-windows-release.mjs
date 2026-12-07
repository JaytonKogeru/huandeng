import assert from 'node:assert/strict';
import { execFile, fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { captureAcceptanceFailure } from './acceptance-diagnostics.mjs';
import { scientificReleaseSvg } from './release-science-fixture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'packages/core/package.json'));
const { _electron: electron } = require('playwright');
const { unzipSync, strFromU8 } = require('fflate');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const execute = promisify(execFile);
const executable = path.resolve(process.argv[2] ?? process.env.HUANDENG_DESKTOP_EXE ?? '');
assert.equal(process.platform, 'win32', 'This acceptance requires native Windows.');
assert.match(executable, /\.exe$/i, 'Pass the packaged HUANDENG executable.');
const applicationDirectory = path.dirname(executable);
const core = path.join(applicationDirectory, 'resources/app/node_modules/@open-slide/core');
const cliFile = path.join(core, 'huandeng.js');
const build = JSON.parse(
  await fs.readFile(path.join(applicationDirectory, 'huandeng-build.json'), 'utf8'),
);
assert.equal(build.product, 'HUANDENG Editor');
assert.equal(build.desktopProtocol, 2);
const evidence = path.join(root, '.verification', `windows-release-${randomUUID()}`);
await fs.mkdir(evidence, { recursive: true });
const profile = path.join(evidence, 'profile');
const runtime = path.join(evidence, 'runtime');
const environment = {
  ...process.env,
  HUANDENG_DESKTOP_DATA_DIR: profile,
  HUANDENG_RUNTIME_DIR: runtime,
};
delete environment.ELECTRON_RUN_AS_NODE;
delete environment.HUANDENG_URL;
delete environment.HUANDENG_DEV_SERVER;
const nodeEnvironment = { ...environment, ELECTRON_RUN_AS_NODE: '1' };
const checks = [];
let application;
let agent;
let page;
let entry;
const report = {
  passed: false,
  productVersion: build.productVersion,
  sourceRevision: build.sourceRevision,
  checks,
};

async function cli(...arguments_) {
  const { stdout } = await execute(executable, [cliFile, ...arguments_], {
    cwd: evidence,
    env: nodeEnvironment,
    windowsHide: true,
    timeout: 90000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}
const activeCli = (...arguments_) => cli('--entry', entry, ...arguments_);
const agentContext = () => agent.callTool({ name: 'huandeng_context', arguments: {} });
function assertAgentDeck(result, expectedDeckId) {
  assert.notEqual(result.isError, true, JSON.stringify(result.content).slice(0, 400));
  const context = JSON.parse(result.content.find((item) => item.type === 'text').text);
  assert.equal(context.deckId, expectedDeckId);
  assert.equal(context.writable, true);
}

async function until(read, accepts, message, timeout = 30000) {
  const deadline = Date.now() + timeout;
  let value;
  while (Date.now() < deadline) {
    value = await read();
    if (accepts(value)) return value;
    await delay(150);
  }
  throw new Error(message);
}

async function readyNewProject(modal, parent, name) {
  return until(
    () =>
      modal.evaluate(() => ({
        parent: document.getElementById('parent-folder').value,
        name: document.getElementById('project-name').value,
        destination: document.getElementById('destination').textContent,
        error: document.getElementById('error').textContent,
        disabled: document.getElementById('create').disabled,
      })),
    (state) =>
      state.parent &&
      state.name &&
      !state.disabled &&
      !state.error &&
      (parent === undefined || state.parent === parent) &&
      (name === undefined || state.name === name) &&
      state.destination ===
        path.join(parent ?? state.parent, (name ?? state.name).trim(), 'deck.pptd'),
    'New Project inputs and destination did not become ready.',
  );
}

async function captureFailureWindows() {
  return Promise.all(
    (application?.context().pages() ?? []).map(async (candidate) => {
      const snapshot = { url: candidate.url().split(/[?#]/, 1)[0] };
      let timeout;
      try {
        await Promise.race([
          (async () => {
            Object.assign(
              snapshot,
              await candidate.evaluate(async () => ({
                modal: window.newProject
                  ? {
                      html: document.documentElement.outerHTML,
                      controls: Array.from(document.querySelectorAll('input, button, output')).map(
                        (element) => ({
                          id: element.id,
                          value: element.value,
                          checked: element.checked,
                          disabled: element.disabled,
                          text: element.textContent,
                        }),
                      ),
                      error: document.getElementById('error')?.textContent,
                    }
                  : null,
                entryPath: (await window.huandengDesktop?.getContext?.())?.entryPath ?? null,
              })),
            );
          })(),
          new Promise((resolve) => {
            timeout = setTimeout(() => {
              snapshot.captureError = 'Window diagnostics timed out after 5 seconds.';
              resolve();
            }, 5000);
          }),
        ]);
      } catch (error) {
        snapshot.captureError = String(error.message ?? error);
      } finally {
        clearTimeout(timeout);
      }
      return snapshot;
    }),
  );
}

async function verifyReaderIsolation(writerEpoch) {
  const children = [];
  async function openReader() {
    const lease = createServer();
    lease.listen(0, '127.0.0.1');
    await once(lease, 'listening');
    const { port } = lease.address();
    await new Promise((resolve, reject) =>
      lease.close((error) => (error ? reject(error) : resolve())),
    );
    const child = fork(
      cliFile,
      ['open', entry, '--port', String(port), '--no-browser', '--read-only'],
      {
        execPath: executable,
        execArgv: [],
        cwd: evidence,
        env: nodeEnvironment,
        stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
        windowsHide: true,
      },
    );
    children.push(child);
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), 20000);
    try {
      const message = await Promise.race([
        once(child, 'message', { signal: deadline.signal }).then(([message]) => message),
        once(child, 'exit', { signal: deadline.signal }).then(([code]) => {
          throw new Error('Read-only document service did not start: ' + code);
        }),
      ]);
      assert.equal(message.type, 'huandeng:ready');
      return { child, url: message.url };
    } finally {
      deadline.abort();
      clearTimeout(timer);
    }
  }
  async function stop(child) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const finished = once(child, 'exit');
    const timeout = setTimeout(() => child.kill(), 3000);
    if (child.connected) child.send({ type: 'huandeng:shutdown' }, () => {});
    try {
      await finished;
    } finally {
      clearTimeout(timeout);
    }
  }
  try {
    const first = await openReader();
    const second = await openReader();
    for (const reader of [first, second]) {
      const explicit = await cli('--entry', entry, '--url', reader.url, 'inspect');
      assert.equal(explicit.writable, false);
      assert.notEqual(explicit.epoch, writerEpoch);
    }
    assert.equal((await activeCli('inspect')).epoch, writerEpoch);
    await stop(first.child);
    assert.equal((await cli('--url', second.url, 'inspect')).writable, false);
    assert.equal((await activeCli('inspect')).epoch, writerEpoch);
  } finally {
    await Promise.all(children.map(stop));
  }
  assert.equal((await activeCli('inspect')).epoch, writerEpoch);
}

async function editor(targetEntry = entry) {
  return until(
    async () => {
      for (const candidate of application.context().pages()) {
        if (!/^http:\/\/127\.0\.0\.1:\d+\/huandeng(?:[/?#]|$)/.test(candidate.url())) continue;
        const context = await candidate
          .evaluate(() => window.huandengDesktop.getContext())
          .catch(() => null);
        if (context?.entryPath === targetEntry) return candidate;
      }
    },
    Boolean,
    'The requested native Editor view did not open.',
    45000,
  );
}

async function start() {
  application = await electron.launch({
    executablePath: executable,
    args: ['--entry', entry],
    cwd: evidence,
    env: environment,
    timeout: 45000,
  });
  application.context().setDefaultTimeout(15000);
  page = await editor();
  await page.locator('[data-hd-editor-canvas]').waitFor({ state: 'visible' });
  const versions = await application.evaluate(() => ({
    electron: process.versions.electron,
    node: process.versions.node,
  }));
  assert.equal(versions.electron, build.electronVersion);
  report.runtime = versions;
}

async function close() {
  const current = application;
  if (!current) return;
  await current.close();
  application = undefined;
}

async function apply(operations) {
  const snapshot = await activeCli('inspect');
  const transaction = {
    requestId: randomUUID(),
    actor: 'windows-release-smoke',
    deckId: snapshot.deckId,
    expected: {
      pages: Object.fromEntries(snapshot.pages.map((slide) => [slide.pageId, slide.pageRevision])),
      manifest: snapshot.manifestRevision,
      metadata: snapshot.metadataRevision,
    },
    operations,
  };
  const file = path.join(evidence, `${transaction.requestId}.json`);
  await fs.writeFile(file, JSON.stringify(transaction));
  const preview = await activeCli('preview', file);
  assert.equal(preview.ok, true);
  const result = await activeCli('apply', file, '--preview-hash', preview.previewHash);
  assert.equal(result.ok, true);
  const duplicate = await activeCli('apply', file, '--preview-hash', preview.previewHash);
  assert.equal(duplicate.operationId, result.operationId);
  return result;
}

async function verifyLegacyDocument() {
  const folder = path.join(evidence, 'Legacy source');
  await fs.mkdir(path.join(folder, 'pages'), { recursive: true });
  entry = path.join(folder, 'deck.pptd');
  const sourceFile = path.join(folder, 'pages/a.page');
  const original = [
    '\uFEFF# Keep the author comment',
    'elements:',
    '  - elementId: older-title',
    '    elementType: text',
    '    bounds: [40, 25, 440, 60]',
    '    content:',
    '      text: "Legacy content" # Do not rewrite this comment',
    '      fontSize: 32',
    '    futureField: [keep, opaque, values]',
    'notes: Original speaker notes',
    '',
  ].join('\r\n');
  const manifest = 'version: v2\r\nsize: [960, 540]\r\npages: [pages/a.page]\r\n';
  await fs.writeFile(entry, manifest);
  await fs.writeFile(sourceFile, original);
  const inspected = await cli('check', entry);
  assert.equal(inspected.pageCount, 1);
  assert.equal(inspected.identityPersisted, false);
  assert.equal(inspected.writable, false);
  assert.equal(await fs.readFile(sourceFile, 'utf8'), original);
  assert.equal(await fs.readFile(entry, 'utf8'), manifest);
  await assert.rejects(fs.stat(path.join(folder, '.huandeng')), { code: 'ENOENT' });

  await start();
  const initial = await activeCli('inspect');
  assert.equal(initial.identityPersisted, true);
  assert.equal(await fs.readFile(sourceFile, 'utf8'), original);
  const { pageId, pageRevision } = initial.pages[0];
  const versionRequest = path.join(evidence, 'legacy-version.json');
  await fs.writeFile(
    versionRequest,
    JSON.stringify({
      requestId: randomUUID(),
      label: 'Original portable version',
      expectedPageRevision: pageRevision,
      expectedMetadataRevision: initial.metadataRevision,
      actor: 'human',
    }),
  );
  const version = await activeCli('record-version', pageId, versionRequest);
  await apply([
    {
      op: 'element.patch',
      pageId,
      elementId: 'older-title',
      set: { 'content.text': 'Edited content' },
    },
  ]);
  assert.equal(
    await fs.readFile(sourceFile, 'utf8'),
    original.replace('Legacy content', 'Edited content'),
  );

  const story = { purpose: '', audience: '', takeaway: '' };
  await apply([
    {
      op: 'project.replace',
      project: {
        schemaVersion: 1,
        mainStory: story,
        sections: [],
        presentations: [
          {
            id: 'acceptance',
            title: 'Same slide twice',
            story,
            items: [
              { id: 'live', kind: 'page', pageId },
              {
                id: 'saved',
                kind: 'page',
                pageId,
                versionId: version.versionId,
                notes: 'Pinned speaker notes',
              },
            ],
          },
        ],
      },
    },
  ]);
  const presentation = await activeCli('presentation', 'acceptance');
  assert.deepEqual(
    presentation.pages.map((item) => item.occurrenceId),
    ['acceptance:live:' + pageId, 'acceptance:saved:' + pageId],
  );
  assert.equal(presentation.pages[0].data.elements[0].content.text, 'Edited content');
  assert.equal(presentation.pages[1].data.elements[0].content.text, 'Legacy content');
  assert.equal(presentation.pages[1].data.notes, 'Pinned speaker notes');
  const presentationExport = await activeCli('export', 'pptx', '--presentation', 'acceptance');
  const parts = unzipSync(await fs.readFile(presentationExport.file));
  assert.match(strFromU8(parts['ppt/slides/slide1.xml']), /Edited content/);
  assert.match(strFromU8(parts['ppt/slides/slide2.xml']), /Legacy content/);
  assert.match(strFromU8(parts['ppt/notesSlides/notesSlide2.xml']), /Pinned speaker notes/);

  const edited = await activeCli('inspect');
  const frame = path.join(evidence, 'old-story-request.json');
  await fs.writeFile(
    frame,
    JSON.stringify({
      requestId: randomUUID(),
      expectedMetadataRevision: edited.metadataRevision,
      actor: 'old-cli',
      source: 'compatibility test',
      recordedAt: new Date().toISOString(),
      requestedChange: 'Keep the outline',
    }),
  );
  await activeCli('frame', pageId, frame);
  const current = await activeCli('inspect');
  assert.equal(current.pages[0].metadata.designIntent.requestedChange, 'Keep the outline');
  const restore = path.join(evidence, 'legacy-restore.json');
  await fs.writeFile(
    restore,
    JSON.stringify({
      requestId: randomUUID(),
      expectedPageRevision: current.pages[0].pageRevision,
      expectedMetadataRevision: current.metadataRevision,
      actor: 'human',
    }),
  );
  await activeCli('restore', pageId, version.versionId, restore);
  assert.equal(
    (await activeCli('inspect', pageId)).data.elements[0].content.text,
    'Legacy content',
  );
  await close();
  await start();
  assert.equal((await activeCli('inspect')).pages[0].pageId, pageId);
  assert.equal(await fs.readFile(entry, 'utf8'), manifest);
  checks.push(
    'A legacy YAML Project preserves source comments and identity, supports old Story dispatch, portable restore, and exports both a live and pinned occurrence.',
  );
}

try {
  const project = await cli(
    'init',
    path.join(evidence, 'Synthetic science 验收'),
    '--title',
    'Scientific release acceptance',
  );
  entry = project.entry;
  const scienceSvg = await scientificReleaseSvg(core);
  await fs.writeFile(path.join(project.root, 'media/science.svg'), scienceSvg);
  await fs.writeFile(
    path.join(project.root, 'media/pixel.png'),
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aA1cAAAAASUVORK5CYII=',
      'base64',
    ),
  );
  await start();
  checks.push('The relocated native package opens a self-contained Unicode/space Project.');
  const snapshot = await activeCli('inspect');
  assert.equal(snapshot.pages.length, 1);
  const pageId = snapshot.pages[0].pageId;
  const context = await page.evaluate(() => window.huandengDesktop.getContext());
  assert.equal((await fetch(`${context.serviceUrl}/__pptd/health`)).status, 200);
  assert.ok([401, 403].includes((await fetch(`${context.serviceUrl}/__pptd/session`)).status));
  checks.push('Protocol 2 CLI authenticates; anonymous session reads are denied.');
  await verifyReaderIsolation(snapshot.epoch);
  checks.push(
    'One writer remains discoverable by Project while two packaged read-only sessions open and close.',
  );

  const elements = [
    {
      elementId: 'smoke-title',
      elementType: 'text',
      bounds: [35, 20, 860, 60],
      content: {
        text: 'Scientific release acceptance',
        fontSize: 30,
        fontFamily: 'Arial',
        bold: true,
      },
    },
    {
      elementId: 'smoke-equation',
      elementType: 'text',
      bounds: [35, 85, 850, 70],
      content: { text: '<p>Editable equation: \\(E = mc^2 + \\frac{1}{2}\\)</p>', fontSize: 24 },
    },
    {
      elementId: 'smoke-chart',
      elementType: 'chart',
      bounds: [35, 190, 480, 285],
      title: 'Synthetic measurements',
      data: {
        cols: ['sample', 'value'],
        rows: [
          ['A', 0],
          ['B', 4],
          ['C', -1],
        ],
      },
      series: [{ type: 'bar', name: 'Value', encode: { x: 'sample', y: 'value' } }],
    },
    {
      elementId: 'smoke-svg',
      elementType: 'image',
      bounds: [550, 190, 360, 200],
      src: 'media/science.svg',
    },
    {
      elementId: 'smoke-embedded-svg',
      elementType: 'image',
      bounds: [550, 405, 140, 80],
      src: `data:image/svg+xml;base64,${Buffer.from(scienceSvg).toString('base64')}`,
    },
    {
      elementId: 'smoke-png',
      elementType: 'image',
      bounds: [695, 405, 20, 20],
      src: 'media/pixel.png',
    },
    {
      elementId: 'smoke-shape',
      elementType: 'shape',
      shapeName: 'hexagon',
      bounds: [730, 405, 100, 80],
      fill: { type: 'solid', color: '#b8d5c9' },
    },
  ];
  const receipt = await apply([
    {
      op: 'page.notes.set',
      pageId,
      text: 'Synthetic data only. Original media and editable equations must survive packaging.',
    },
    ...elements.map((element) => ({ op: 'element.add', pageId, element })),
  ]);
  assert.ok(receipt.operationId);
  await page.locator('[data-hd-editor-canvas] .katex').first().waitFor({ state: 'visible' });
  await page.waitForFunction(() => {
    const images = [...document.querySelectorAll('[data-hd-editor-canvas] img')];
    return images.length >= 3 && images.every((image) => image.complete && image.naturalWidth > 0);
  });
  await page.evaluate(async () => document.fonts.ready);
  checks.push(
    'Packaged CLI preview/apply is idempotent; formula, chart, PNG and scientific file/data SVG with clips, masks, filters and an embedded font render.',
  );
  // Real desktop gestures: do not regress into browser text selection or wheel stepping.
  const chrome = page.locator('.hd-editor h1').first();
  const labelBounds = await chrome.boundingBox();
  assert.ok(labelBounds);
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await page.mouse.move(labelBounds.x + 2, labelBounds.y + labelBounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    labelBounds.x + labelBounds.width - 2,
    labelBounds.y + labelBounds.height / 2,
    { steps: 8 },
  );
  await page.mouse.up();
  assert.equal(await page.evaluate(() => window.getSelection()?.toString()), '');
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).userSelect), 'none');
  const home = application
    .context()
    .pages()
    .find((view) => view.url().endsWith('welcome.html'));
  assert.ok(home);
  assert.equal(await home.evaluate(() => getComputedStyle(document.body).userSelect), 'none');
  const searchField = page
    .locator('input:not([type]):visible, input[type=text]:visible, input[type=search]:visible')
    .first();
  await searchField.fill('Scientific');
  await searchField.selectText();
  assert.equal(
    await searchField.evaluate((field) => field.selectionEnd - field.selectionStart),
    10,
  );
  await searchField.fill('');
  checks.push('Desktop chrome cannot be text-selected; editable input text remains selectable.');

  const toolbar = page.getByRole('toolbar');
  const tools = toolbar.locator('button:visible:enabled');
  await tools.first().focus();
  assert.equal(
    await tools.evaluateAll((buttons) => buttons.filter((button) => button.tabIndex === 0).length),
    1,
  );
  const firstTool = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  await page.keyboard.press('ArrowRight');
  assert.notEqual(
    await page.evaluate(() => document.activeElement?.getAttribute('aria-label')),
    firstTool,
  );
  assert.ok(await toolbar.evaluate((element) => element.contains(document.activeElement)));
  await page.keyboard.press('Tab');
  assert.equal(
    await toolbar.evaluate((element) => element.contains(document.activeElement)),
    false,
  );
  const menuButton = toolbar.locator('button[aria-haspopup=menu]:enabled').first();
  await menuButton.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menu').first().waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await page.getByRole('menu').first().waitFor({ state: 'hidden' });
  assert.ok(await menuButton.evaluate((element) => document.activeElement === element));
  checks.push('Toolbar has one Tab stop, arrows move focus, and menu close restores it.');

  const canvas = page.locator('[data-hd-editor-canvas]');
  await canvas.focus();
  await page.keyboard.press('Escape');
  // Escape clears the previous selection; a pointer click on the first object starts traversal.
  const titleObject = canvas.locator('[data-hd-element-id=smoke-title]');
  await titleObject.click();
  for (let index = 0; index < elements.length; index++) await page.keyboard.press('Tab');
  assert.equal(await canvas.evaluate((element) => element.contains(document.activeElement)), false);
  await titleObject.dblclick();
  const inlineEditor = page.locator('[data-hd-inline-editor]');
  await inlineEditor.waitFor({ state: 'visible' });
  assert.equal(
    await inlineEditor.evaluate((element) => getComputedStyle(element).userSelect),
    'text',
  );
  await page.keyboard.press('Escape');
  await titleObject.click();
  // Compact windows deliberately show only one dock. Open the actual Inspector first.
  const showInspector = page.locator('[data-hd-show-dock="inspector"]:visible');
  if (await showInspector.count()) await showInspector.click();
  const number = page.locator('input[type=number]:visible:enabled').first();
  await number.focus();
  const initialNumber = await number.inputValue();
  const fieldBounds = await number.boundingBox();
  assert.ok(fieldBounds);
  await page.mouse.move(
    fieldBounds.x + fieldBounds.width / 2,
    fieldBounds.y + fieldBounds.height / 2,
  );
  await page.mouse.wheel(0, -120);
  await delay(150);
  assert.equal(await number.inputValue(), initialNumber);
  assert.ok(await number.evaluate((element) => document.activeElement === element));
  await page.keyboard.press('ArrowUp');
  assert.notEqual(await number.inputValue(), initialNumber);
  await page.keyboard.press('Escape');
  checks.push(
    'Canvas traversal exits; inline editing and deliberate number stepping work without wheel mutation.',
  );

  const showNavigation = page.locator('[data-hd-show-dock="navigation"]:visible');
  if (await showNavigation.count()) await showNavigation.click();
  const separator = page.locator('[data-hd-panel-resizer=x]').first();
  const separatorBounds = await separator.boundingBox();
  assert.ok(separatorBounds && separatorBounds.width >= 9);
  const initialWidth = await separator.getAttribute('aria-valuenow');
  await page.mouse.move(separatorBounds.x + separatorBounds.width / 2, separatorBounds.y + 120);
  await page.mouse.down();
  try {
    await page.mouse.move(
      separatorBounds.x + separatorBounds.width / 2 + 25,
      separatorBounds.y + 120,
      { steps: 5 },
    );
    await page.waitForFunction(
      (width) =>
        document.querySelector('[data-hd-panel-resizer=x]')?.getAttribute('aria-valuenow') !==
        width,
      initialWidth,
    );
    await page.keyboard.press('Escape');
  } finally {
    await page.mouse.up();
  }
  await page.waitForFunction(
    (width) =>
      document.querySelector('[data-hd-panel-resizer=x]')?.getAttribute('aria-valuenow') === width,
    initialWidth,
  );
  checks.push('Panel separator has a wider hit target and Escape cancels a real drag.');

  const shape = page.locator('[data-hd-editor-canvas] [data-hd-element-id="smoke-shape"]');
  await shape.click();
  // The CI runner owns an isolated Windows desktop/clipboard. Never touch an
  // author's real clipboard when running the same smoke on an operator workstation.
  if (process.env.HUANDENG_CI_CLIPBOARD_SMOKE === '1') {
    await page.keyboard.press('Control+c');
    const copied = await until(
      () => page.evaluate(async () => window.huandengDesktop.readRichClipboard()),
      (payload) => !!payload?.json && !!payload?.pngBase64,
      'The native Editor did not write an image and HUANDENG editable payload.',
      30_000,
    );
    const editable = JSON.parse(copied.json);
    assert.equal(editable.kind, 'huandeng-elements');
    assert.equal(editable.deckId, snapshot.deckId);
    assert.ok(editable.elements.some((element) => element.elementId === 'smoke-shape'));
    const copiedPng = Buffer.from(copied.pngBase64, 'base64');
    assert.ok(copiedPng.length > 100, 'The copied image was empty.');
    assert.equal(copiedPng.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    const pixels = await page.evaluate(async (png) => {
      const binary = atob(png);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0);
      let opaque = 0;
      const sample = context.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let index = 3; index < sample.length; index += 4) {
        if (sample[index] >= 200) opaque += 1;
      }
      return { width: bitmap.width, height: bitmap.height, opaque };
    }, copied.pngBase64);
    assert.ok(pixels.width > 30 && pixels.height > 30, 'The image crop was invalid.');
    assert.ok(pixels.opaque > 100, 'The clipboard image was transparent/blank.');
    checks.push(
      'Actual packaged UI Ctrl+C wrote nonblank PNG plus editable HUANDENG metadata through the native Windows clipboard.',
    );
  }
  await page.keyboard.press('Delete');
  const hasShape = async () =>
    (await activeCli('inspect', pageId)).data.elements.some(
      (element) => element.elementId === 'smoke-shape',
    );
  await until(hasShape, (value) => !value, 'UI Delete was not saved.');
  await page.keyboard.press('Control+z');
  await until(hasShape, Boolean, 'UI Undo was not saved.');
  await page.keyboard.press('Control+y');
  await until(hasShape, (value) => !value, 'UI Redo was not saved.');
  await page.keyboard.press('Control+z');
  await until(hasShape, Boolean, 'The final undo was not saved.');
  checks.push('Native keyboard editing, durable save, Undo and Redo succeed.');
  await page.screenshot({ path: path.join(evidence, 'science-editor.png') });
  const configuration = await page.evaluate(() =>
    window.huandengDesktop.getAgentConfiguration('chatgpt'),
  );
  assert.ok(configuration.pluginPath.startsWith(applicationDirectory));
  const connection = JSON.parse(configuration.configuration);
  assert.equal(connection.environment.HUANDENG_ENTRY, entry);
  assert.equal(connection.arguments.context[0], cliFile);
  assert.equal(connection.command, executable);
  checks.push('Agent setup resolves the relocated package and the selected Project.');

  const transport = new StdioClientTransport({
    command: executable,
    args: [path.join(configuration.pluginPath, 'scripts/launch-mcp.mjs')],
    env: { ...nodeEnvironment, HUANDENG_ENTRY: entry, HUANDENG_CLI: cliFile },
    stderr: 'pipe',
    cwd: evidence,
  });
  agent = new Client({ name: 'windows-release-smoke', version: '1.0.0' }, { capabilities: {} });
  await agent.connect(transport);
  assert.ok((await agent.listTools()).tools.some((tool) => tool.name === 'huandeng_context'));
  assertAgentDeck(await agentContext(), snapshot.deckId);
  const versionFile = path.join(evidence, 'capture-checkpoint.json');
  const saved = await activeCli('inspect');
  await fs.writeFile(
    versionFile,
    JSON.stringify({
      requestId: randomUUID(),
      label: 'Saved review test',
      expectedPageRevision: saved.pages[0].pageRevision,
      expectedMetadataRevision: saved.metadataRevision,
      actor: 'human',
    }),
  );
  const version = await activeCli('record-version', pageId, versionFile);
  assert.equal(version.kind, 'checkpoint');
  const captureCases = [
    [{ reviewOperationId: receipt.operationId }, { reviewOperationId: receipt.operationId }],
    [
      { inspector: 'animation', sidebar: 'files', locale: 'zh-CN' },
      { inspector: 'animation', sidebar: 'files', locale: 'zh-CN' },
    ],
    [{ inspector: 'layout' }, { inspector: 'properties' }],
    [{ dialog: 'export' }, { dialog: 'export' }],
    [
      { historyVersionId: version.versionId },
      { view: 'history', historyVersionId: version.versionId },
    ],
  ];
  for (const [options, expected] of captureCases) {
    const capture = await agent.callTool({
      name: 'huandeng_editor_capture',
      arguments: { deckId: snapshot.deckId, pageId, ...options },
    });
    assert.notEqual(capture.isError, true, JSON.stringify(capture.content).slice(0, 500));
    const captured = JSON.parse(capture.content.find((item) => item.type === 'text').text);
    for (const [key, value] of Object.entries(expected))
      assert.equal(captured.state[key], value, key);
    assert.match(captured.path, /^media\/imported\/[a-f0-9]{64}\.png$/);
    const png = await fs.readFile(path.join(project.root, captured.path));
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  }
  checks.push(
    'Packaged MCP captures the actual saved Review, Animation, legacy Layout alias, Export and named History.',
  );
  checks.push('The bundled MCP stdio server connects and reads the exact Project.');

  report.exports = {};
  for (const format of ['pdf', 'pptx']) {
    const exported = await activeCli('export', format);
    assert.ok(exported.file, 'The export did not return its saved artifact.');
    const bytes = await fs.readFile(exported.file);
    assert.ok(bytes.length > 1000);
    if (format === 'pdf') assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
    else {
      const files = unzipSync(bytes);
      const slide = strFromU8(files['ppt/slides/slide1.xml']);
      assert.match(slide, /<m:oMath/);
      assert.match(slide, /<c:chart/);
      assert.ok(Object.keys(files).some((name) => name.startsWith('ppt/media/')));
      assert.ok(Object.keys(files).some((name) => name.endsWith('.xlsx')));
    }
    await fs.copyFile(exported.file, path.join(evidence, `science.${format}`));
    report.exports[format] = { bytes: bytes.length, fileName: exported.fileName };
  }
  checks.push(
    'PDF and PPTX export succeed; PPTX retains editable Office math and a chart workbook.',
  );
  const rendered = await activeCli('render', pageId);
  const png = await fs.readFile(rendered.file);
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16), 1920);
  assert.equal(png.readUInt32BE(20), 1080);
  report.exports.png = { bytes: png.length, width: 1920, height: 1080 };
  checks.push('Packaged CLI renders the saved slide to a nonempty PNG at the expected resolution.');
  const archiveJob = await activeCli('export', 'zip');
  const archive = await until(
    () => activeCli('export-status', archiveJob.id),
    (status) => status.state === 'completed',
    'The packaged Editor did not finish its project archive.',
  );
  const zipBytes = await fs.readFile(archive.result.file);
  const projectFiles = unzipSync(zipBytes);
  assert.ok(projectFiles['deck.pptd']);
  assert.ok(projectFiles['media/science.svg']);
  report.exports.zip = { bytes: zipBytes.length, fileName: archive.result.fileName };
  checks.push(
    'The packaged Editor publishes an editable project ZIP with the manifest and originals.',
  );

  const nativeResume = await application.evaluate(({ BrowserWindow }) => {
    const hosts = BrowserWindow.getAllWindows().filter((candidate) =>
      candidate.webContents.getURL().endsWith('/workspace-shell.html'),
    );
    if (hosts.length !== 1) throw new Error('Expected one acceptance host window.');
    const host = hosts[0];
    const before = {
      visible: host.isVisible(),
      minimized: host.isMinimized(),
      contentSize: host.getContentSize(),
    };
    if (host.isMinimized()) host.restore();
    if (!host.isVisible()) host.show();
    return { id: host.id, before };
  });
  report.nativeGuiResume = {
    ...nativeResume,
    after: await until(
      () =>
        application.evaluate(({ BrowserWindow }, id) => {
          const host = BrowserWindow.fromId(id);
          if (!host || host.isDestroyed()) throw new Error('Acceptance host closed.');
          return {
            visible: host.isVisible(),
            minimized: host.isMinimized(),
            contentSize: host.getContentSize(),
          };
        }, nativeResume.id),
      (value) => value.visible && !value.minimized && value.contentSize.every((size) => size > 0),
      'Acceptance host did not become interactive before New Project.',
    ),
  };
  await page.waitForFunction(() => innerWidth > 0 && innerHeight > 0);
  await application.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] });
  }, evidence);
  await page.evaluate(() => {
    void window.huandengDesktop.newProject();
  });
  let modal = await until(
    () =>
      Promise.resolve(
        application
          .context()
          .pages()
          .find((candidate) => candidate.url().endsWith('/new-project.html')),
      ),
    Boolean,
    'New Project dialog did not open.',
  );
  await readyNewProject(modal);
  await modal.locator('#browse').click();
  await readyNewProject(modal, evidence);
  await modal.locator('#project-name').fill('Cancelled project');
  await readyNewProject(modal, evidence, 'Cancelled project');
  const cancelled = modal.waitForEvent('close');
  await modal
    .locator('#cancel')
    .click()
    .catch((error) => {
      if (
        !modal.isClosed() ||
        !String(error).includes('Target page, context or browser has been closed')
      )
        throw error;
    });
  await cancelled;
  assert.equal(page.isClosed(), false, 'Cancelling New Project must retain the editor.');
  await page.locator('[data-hd-editor-canvas]').waitFor({ state: 'visible' });
  assert.equal(
    await fs.access(path.join(evidence, 'Cancelled project')).then(
      () => true,
      () => false,
    ),
    false,
  );
  await page.evaluate(() => {
    void window.huandengDesktop.newProject();
  });
  modal = await until(
    () =>
      Promise.resolve(
        application
          .context()
          .pages()
          .find((candidate) => candidate.url().endsWith('/new-project.html')),
      ),
    Boolean,
    'New Project dialog did not reopen.',
  );
  await readyNewProject(modal);
  await modal.locator('#browse').click();
  await readyNewProject(modal, evidence);
  const practiceName = 'Native practice 练习';
  const nativeEntry = path.join(evidence, practiceName, 'deck.pptd');
  report.newProjectExpected = { parent: evidence, name: practiceName, entryPath: nativeEntry };
  await modal.locator('#project-name').fill(practiceName);
  await modal.locator('input[value="guide"]').check();
  await readyNewProject(modal, evidence, practiceName);
  await modal.locator('#create').click();
  const practice = await editor(nativeEntry);
  await practice.locator('[data-hd-editor-canvas]').waitFor({ state: 'visible' });
  assert.equal((await cli('--entry', nativeEntry, 'inspect')).pages.length, 3);
  await practice.evaluate((target) => window.huandengDesktop.openRecent(target), entry);
  page = await editor();
  checks.push(
    'Native New Project cancel preserves the folder; the practice option creates three editable slides.',
  );

  await close();
  await until(
    agentContext,
    (result) => result.isError === true,
    'The Agent still reports a live Project after its writer closed.',
    10000,
  );
  await start();
  const reopenedSession = await activeCli('inspect');
  assert.notEqual(reopenedSession.epoch, snapshot.epoch);
  assertAgentDeck(await agentContext(), reopenedSession.deckId);
  assert.equal(reopenedSession.deckId, snapshot.deckId);
  checks.push('The same packaged Agent stdio connection resumes the same Project after a restart.');
  const reopened = await activeCli('inspect', pageId);
  assert.equal(
    reopened.data.notes,
    'Synthetic data only. Original media and editable equations must survive packaging.',
  );
  assert.equal(reopened.data.elements.length, elements.length);
  assert.ok(reopened.data.elements.some((element) => element.elementId === 'smoke-shape'));
  checks.push('Normal close and reopen retain the saved page, notes and original assets.');
  await close();
  await verifyLegacyDocument();
  await close();
  report.passed = true;
} catch (error) {
  report.error = String(error.message ?? error);
  report.failureDiagnostics = await captureAcceptanceFailure(application);
  report.failureWindows = await captureFailureWindows().catch((captureError) => [
    { captureError: String(captureError.message ?? captureError) },
  ]);
  if (page && !page.isClosed())
    await page.screenshot({ path: path.join(evidence, 'failure.png') }).catch(() => {});
  throw error;
} finally {
  await agent?.close().catch(() => {});
  await close().catch(() => {});
  await fs.writeFile(path.join(evidence, 'result.json'), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(
    `${JSON.stringify({ passed: report.passed, evidence, checks: checks.length })}\n`,
  );
}
