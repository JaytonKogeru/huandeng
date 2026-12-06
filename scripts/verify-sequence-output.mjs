import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const requireCore = createRequire(path.join(root, 'packages/core/package.json'));
const { _electron } = requireCore('playwright');
const { strFromU8, unzipSync } = requireCore('fflate');
const { createProject } = createRequire(path.join(root, 'packages/desktop/package.json'))(
  './project.cjs',
);
const execute = promisify(execFile);
assert.ok(process.argv[2], 'Pass the exact packaged HUANDENG Editor executable.');
const executable = path.resolve(process.argv[2]);
const repinBaseline = process.argv.includes('--baseline-repin');
const baseline = repinBaseline || process.argv.includes('--baseline');
const cliPath = path.join(
  path.dirname(executable),
  'resources/app/node_modules/@open-slide/core/huandeng.js',
);
const build = JSON.parse(
  await fs.readFile(path.join(path.dirname(executable), 'huandeng-build.json'), 'utf8'),
);
const evidence = path.join(root, '.verification', `sequence-output-${randomUUID()}`);
const profile = path.join(evidence, 'profile');
await fs.mkdir(profile, { recursive: true });
await fs.writeFile(path.join(profile, 'preferences.json'), JSON.stringify({ uiLocale: 'en' }));
const env = {
  ...process.env,
  HUANDENG_DESKTOP_DATA_DIR: profile,
  HUANDENG_RUNTIME_DIR: path.join(evidence, 'runtime'),
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.HUANDENG_DEV_SERVER;
delete env.HUANDENG_URL;

const log = { passed: false, revision: build.sourceRevision, evidence, checks: [], pageErrors: [] };
const openingTitle = 'Synthetic notes: current source';
const archivedTitle = 'Start with one change you can verify';
const collectionA = 'conference';
const collectionB = 'laboratory';
const colors = { source: '#15803d', a: '#b45309', pinned: '#bf2451', b: '#6d28d9' };
const outputLabel = {
  source: 'MAIN TRACK',
  a: 'CONFERENCE TRACK',
  pinned: 'PINNED ONLY',
  b: 'LAB TRACK',
};
const aRGB = [180, 83, 9];
let app;
let editor;
let entry;

async function until(read, failure, timeout = 18000) {
  const end = Date.now() + timeout;
  for (;;) {
    const result = await read();
    if (result) return result;
    if (Date.now() > end) throw new Error(failure);
    await delay(75);
  }
}

async function check(name, fn) {
  await fn();
  log.checks.push(name);
  console.log(`PASS ${name}`);
}
async function fixture() {
  for (let variant = 0; variant < 10; variant++) {
    const target = await createProject(path.join(evidence, `Synthetic sequence proof ${variant}`), {
      template: 'guide',
      locale: 'en',
    });
    const key = await fs.realpath(path.dirname(target));
    const hash = createHash('sha256')
      .update(process.platform === 'win32' ? key.toLowerCase() : key)
      .digest('hex');
    const port = 20000 + (parseInt(hash.slice(0, 8), 16) % 40000);
    const available = await new Promise((resolve) => {
      const probe = createServer();
      probe.once('error', () => resolve(false));
      probe.listen({ host: '127.0.0.1', port, exclusive: true }, () =>
        probe.close(() => resolve(true)),
      );
    });
    if (available) return target;
  }
  throw new Error('No available writer lock port for this synthetic fixture.');
}
async function cli(...args) {
  const { stdout } = await execute(executable, [cliPath, '--entry', entry, ...args], {
    cwd: evidence,
    env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
    windowsHide: true,
    timeout: 30000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}
async function apply(operations) {
  const snapshot = await cli('inspect');
  const request = path.join(evidence, `${randomUUID()}.json`);
  await fs.writeFile(
    request,
    JSON.stringify({
      requestId: randomUUID(),
      actor: 'sequence-output-proof',
      deckId: snapshot.deckId,
      expected: {
        metadata: snapshot.metadataRevision,
        manifest: snapshot.manifestRevision,
        pages: Object.fromEntries(snapshot.pages.map((p) => [p.pageId, p.pageRevision])),
      },
      operations,
    }),
  );
  const preview = await cli('preview', request);
  assert.equal((await cli('apply', request, '--preview-hash', preview.previewHash)).ok, true);
}
function group(id, x, y, scope = { kind: 'all' }) {
  return {
    id,
    title: outputLabel[id],
    scope,
    layers: [
      {
        id: 'chip',
        element: {
          elementId: 'chip',
          elementType: 'shape',
          shapeName: 'rect',
          bounds: [x, y, 0.055, 0.1],
          fill: { type: 'solid', color: colors[id] },
        },
      },
      {
        id: 'label',
        element: {
          elementId: 'label',
          elementType: 'text',
          bounds: [x + 0.068, y, 0.31, 0.1],
          content: {
            text: outputLabel[id],
            fontSize: 26,
            color: '#171717',
            align: ['left', 'middle'],
          },
        },
      },
    ],
  };
}
const presentRoot = '[data-hd-presenter-slide]';
const cutRoot = '[data-hd-cut-preview]';
const appearance = (within, id, layer = 'chip') =>
  editor.locator(
    `${within} [data-hd-element-id=${JSON.stringify(`hd-cut:${id.length}:${id}:${layer}`)}]`,
  );
const title = (within) => editor.locator(`${within} [data-hd-element-id="title"]`);
const thumbnail = (occurrence) =>
  editor.locator(`[data-hd-thumbnail-key=${JSON.stringify(occurrence)}]`);
const selector = () => editor.locator('.hd-collection-select');
const presentMenu = () => editor.locator('[data-hd-presentation-menu]');
const dialog = () => editor.locator('[data-hd-export-dialog]');
const exportButton = () => editor.getByRole('button', { name: 'Export', exact: true });
const cutChoice = () => dialog().locator('[data-hd-export-content]');
const showScope = async (expected) => {
  await until(
    async () =>
      (await editor.locator('[data-hd-editor]').getAttribute('data-hd-workbench')) === expected,
    `Workspace did not switch to ${expected}`,
  );
};
const showTitle = async (expected, within = presentRoot) => {
  await until(
    async () =>
      (await title(within).count()) && (await title(within).innerText()).includes(expected),
    `The native frame did not show ${expected}`,
  );
};
async function showOccurrence(expected) {
  await until(
    async () =>
      (await editor.locator(presentRoot).count()) &&
      (await editor.locator(presentRoot).getAttribute('data-hd-presenter-occurrence')) === expected,
    `Presenter did not reach occurrence ${expected}`,
  );
}
async function stopPresenting() {
  await editor.keyboard.press('Escape');
  await editor.locator('[data-hd-presenter]').waitFor({ state: 'hidden' });
}
async function screen(name) {
  for (const popup of [editor.getByRole('menu'), dialog()]) {
    if (!(await popup.isVisible())) continue;
    await until(
      () => popup.evaluate((element) => Number(getComputedStyle(element).opacity) >= 0.99),
      'The native popup transition did not settle.',
    );
  }
  await editor.screenshot({ path: path.join(evidence, `${name}.png`) });
}
async function normalizedX(within, id) {
  const element = await appearance(within, id).boundingBox();
  const page = await editor.locator(`${within} [data-pptd-page]`).boundingBox();
  assert.ok(element && page && page.width > 0);
  return (element.x - page.x) / page.width;
}
async function openExport(format) {
  await until(() => exportButton().isEnabled(), 'The current output did not become ready.');
  await exportButton().click();
  await dialog().waitFor();
  await dialog().getByRole('combobox').first().selectOption(format);
}
async function closeExport() {
  await editor.keyboard.press('Escape');
  await dialog().waitFor({ state: 'hidden' });
}
async function staticExport(format, name, sourceOnly = false, includeHidden = false) {
  await openExport(format);
  if (!baseline) {
    assert.equal(
      await cutChoice().inputValue(),
      'with-tracks',
      'Each newly opened delivery defaults to the current track composition.',
    );
    if (sourceOnly) await cutChoice().selectOption('source-only');
  }
  if (includeHidden)
    await dialog()
      .getByText(/Include hidden slides/)
      .click();
  if (name === 'pinned-composed') await screen('export-scope-1040');
  const response = editor.waitForResponse(
    (r) =>
      r.request().method() === 'POST' &&
      r.url().endsWith(format === 'png' ? '/__pptd/render' : '/__pptd/export'),
    { timeout: 45000 },
  );
  await dialog()
    .getByRole('button', { name: /^(Start export|Export again)$/i })
    .click();
  const returned = await response;
  const artifact = await returned.json();
  assert.ok(returned.ok(), JSON.stringify(artifact));
  await dialog().locator('[data-hd-export-result]').waitFor();
  await fs.copyFile(artifact.file, path.join(evidence, `${name}.${format}`));
  await closeExport();
  return { artifact, request: returned.request().postDataJSON() };
}
async function repinDuringOutput(occurrenceId, project) {
  await thumbnail(occurrenceId).click();
  await openExport('png');
  const url = '**/__pptd/render';
  let release;
  const hold = new Promise((resolve) => {
    release = resolve;
  });
  let intercepted;
  const requested = new Promise((resolve) => {
    intercepted = resolve;
  });
  const returned = editor.waitForResponse((response) => response.url().endsWith('/__pptd/render'));
  await editor.route(url, async (route) => {
    intercepted();
    await hold;
    await route.continue();
  });
  try {
    await dialog()
      .getByRole('button', { name: /^(Start export|Export again)$/i })
      .click();
    await Promise.race([
      requested,
      delay(6000).then(() => {
        throw new Error('Editor did not request PNG.');
      }),
    ]);
    const modified = structuredClone(project);
    delete modified.presentations[0].items[2].versionId;
    await apply([{ op: 'project.replace', project: modified }]);
    release();
    const response = await returned;
    return {
      status: response.status(),
      body: await response.json(),
      request: response.request().postDataJSON(),
    };
  } finally {
    release();
    await editor.unroute(url);
    await closeExport();
    await apply([{ op: 'project.replace', project }]);
  }
}
async function completedExport(format) {
  const finished = editor.waitForResponse(
    async (response) => {
      if (!/\/__pptd\/exports\/[^/]+\/status$/.test(response.url())) return false;
      const body = await response.json().catch(() => null);
      return body?.format === format && ['completed', 'failed', 'cancelled'].includes(body.state);
    },
    { timeout: 90000 },
  );
  await dialog()
    .getByRole('button', { name: /^(Start export|Export again)$/i })
    .click();
  const status = await (await finished).json();
  assert.equal(status.state, 'completed', status.error);
  await dialog().locator('[data-hd-export-result]').waitFor();
  return status.result;
}
async function pixel(bytes, x, y) {
  return editor.evaluate(
    async ({ base64, x, y }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return Array.from(
        context.getImageData(Math.floor(image.width * x), Math.floor(image.height * y), 1, 1).data,
      );
    },
    { base64: bytes.toString('base64'), x, y },
  );
}
function approximately(actual, expected, tolerance = 1) {
  return expected.every((value, index) => Math.abs(actual[index] - value) <= tolerance);
}
async function imageEvidence(name, expectedX = 0.61, expected = aRGB) {
  const bytes = await fs.readFile(path.join(evidence, `${name}.png`));
  const color = await pixel(bytes, expectedX, 0.8);
  assert.ok(approximately(color, expected), `${name} pixel was ${color}`);
  return color;
}
function pageProof(collection, item, pageId) {
  return `${collection}:${item}:${pageId}`;
}

try {
  entry = await fixture();
  app = await _electron.launch({ executablePath: executable, args: [entry], cwd: evidence, env });
  editor = await until(
    () =>
      app
        .context()
        .pages()
        .find((page) => /\/huandeng(?:\?|$)/.test(page.url())),
    'Actual Windows Editor renderer did not open.',
  );
  editor.setDefaultTimeout(16000);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1040, 680));
  editor.on('pageerror', (error) => log.pageErrors.push(error.message));
  await editor.locator('[data-hd-editor-canvas] [data-pptd-page]').waitFor();
  const raw = await cli('inspect');
  if (!baseline)
    await check(
      'Legacy no-track project keeps normal presentation and export options.',
      async () => {
        await presentMenu().click();
        assert.equal(await editor.locator('[data-hd-present-source-from]').count(), 0);
        await editor.keyboard.press('Escape');
        await editor.keyboard.press('F5');
        await showTitle(archivedTitle);
        await stopPresenting();
        await openExport('png');
        assert.equal(await cutChoice().count(), 0);
        const ready = editor.waitForResponse(
          (r) => r.request().method() === 'POST' && r.url().endsWith('/__pptd/render'),
        );
        await dialog().getByRole('button', { name: 'Start export', exact: true }).click();
        const result = await (await ready).json();
        assert.equal(result.report.cut, undefined);
        assert.doesNotMatch(result.fileName, /-cut\.png$/);
        await closeExport();
      },
    );
  const [first, hidden, last] = raw.pages;
  const pinnedOccurrence = pageProof(collectionA, 'again', first.pageId);
  const startOccurrence = pageProof(collectionA, 'begin', first.pageId);
  const hiddenOccurrence = pageProof(collectionA, 'extra', hidden.pageId);
  const bOccurrence = pageProof(collectionB, 'only', last.pageId);
  const versionRequest = path.join(evidence, 'version.json');
  await fs.writeFile(
    versionRequest,
    JSON.stringify({
      requestId: randomUUID(),
      label: 'Original archived slide',
      actor: 'human',
      expectedPageRevision: first.pageRevision,
      expectedMetadataRevision: raw.metadataRevision,
    }),
  );
  const version = await cli('record-version', first.pageId, versionRequest);
  const story = { purpose: '', audience: '', takeaway: '' };
  const project = {
    schemaVersion: 1,
    mainStory: story,
    sections: [],
    presentations: [
      {
        id: collectionA,
        title: 'Conference proof',
        story,
        items: [
          { id: 'begin', kind: 'page', pageId: first.pageId, notes: 'Live occurrence notes' },
          { id: 'extra', kind: 'page', pageId: hidden.pageId },
          {
            id: 'again',
            kind: 'page',
            pageId: first.pageId,
            versionId: version.versionId,
            notes: 'Archived occurrence notes',
          },
        ],
      },
      {
        id: collectionB,
        title: 'Lab proof',
        story,
        items: [{ id: 'only', kind: 'page', pageId: last.pageId }],
      },
    ],
  };
  const sheets = [
    { sequenceId: null, groups: [group('source', 0.58, 0.75)] },
    {
      sequenceId: collectionA,
      groups: [
        group('a', 0.58, 0.75),
        group('pinned', 0.58, 0.58, { kind: 'pages', occurrenceIds: [pinnedOccurrence] }),
      ],
    },
    { sequenceId: collectionB, groups: [group('b', 0.58, 0.75)] },
  ];
  await apply([
    {
      op: 'element.patch',
      pageId: first.pageId,
      elementId: 'title',
      set: { 'content.text': openingTitle },
    },
    { op: 'metadata.patch', pageId: hidden.pageId, set: { hidden: true } },
    { op: 'project.replace', project },
    ...sheets.map((item) => ({ op: 'cut.replace', sheet: { schemaVersion: 1, ...item } })),
  ]);
  const projectFolder = path.dirname(entry);
  const metadataPath = path.join(projectFolder, '.huandeng/project.json');
  const sourcePaths = [
    entry,
    metadataPath,
    ...raw.pages.map((item) => path.join(projectFolder, item.path)),
  ];
  const savedBytes = await Promise.all(sourcePaths.map((file) => fs.readFile(file)));
  const savedMetadata = JSON.parse(savedBytes[1]);
  await selector().selectOption(collectionA);
  await editor.locator('[data-hd-workbench-mode="cut"]').click();
  await showScope('cut');
  await appearance(cutRoot, 'a').waitFor();
  await showTitle(openingTitle, cutRoot);
  const cutX = await normalizedX(cutRoot, 'a');
  await screen('cut-preview-1040');
  await editor.locator('[data-hd-workbench-mode="pages"]').click();
  await showScope('pages');
  const editCanvas = '[data-hd-editor-canvas]';
  await showTitle(openingTitle, editCanvas);
  assert.equal(await appearance(editCanvas, 'a').count(), 0, 'Source authoring remains clean.');
  await editor.keyboard.press('F5');
  await showOccurrence(startOccurrence);
  await showTitle(openingTitle);
  await screen('edit-pages-default-presenter');
  log.before = {
    previewTrackX: cutX,
    seenFromEditPages: (await appearance(presentRoot, 'a').count()) === 1,
  };
  if (baseline) {
    await stopPresenting();
    await thumbnail(pinnedOccurrence).click();
    if (repinBaseline) {
      log.repinBaseline = await repinDuringOutput(pinnedOccurrence, project);
      assert.equal(
        log.repinBaseline.status,
        409,
        'Re-pinning the copied occurrence while exporting should stop the stale PNG request.',
      );
    }
    const missing = await staticExport('png', 'baseline-pinned');
    log.before.pngHasCut = missing.artifact.report.cut === true;
    log.before.pngRequest = missing.request;
    assert.ok(
      log.before.seenFromEditPages && log.before.pngHasCut,
      'From Edit Pages, Cut Desk visible but both F5 and the PNG default omit the track: ' +
        JSON.stringify(log.before),
    );
  }

  await check(
    'Edit Pages F5 matches the Cut preview, preserves live order, and skips hidden pages.',
    async () => {
      await appearance(presentRoot, 'a').waitFor({ timeout: 4000 });
      assert.match(await title(editCanvas).innerText(), /Synthetic notes: current source/);
      assert.equal(
        await appearance(editCanvas, 'a').count(),
        0,
        'Playing a cut leaves the underlying authoring canvas source-only.',
      );
      assert.ok(Math.abs((await normalizedX(presentRoot, 'a')) - cutX) < 0.004);
      assert.equal(await appearance(presentRoot, 'source').count(), 0);
      assert.equal(await appearance(presentRoot, 'b').count(), 0);
      assert.equal(await appearance(presentRoot, 'pinned').count(), 0);
      await editor.locator(presentRoot).press('ArrowRight');
      await showOccurrence(pinnedOccurrence);
      await showTitle(archivedTitle);
      await appearance(presentRoot, 'a').waitFor();
      await appearance(presentRoot, 'pinned').waitFor();
      await stopPresenting();
    },
  );
  await check(
    'Shift+F5 and source-only start at the same exact pinned occurrence with its own notes.',
    async () => {
      await thumbnail(pinnedOccurrence).click();
      await editor.keyboard.press('Shift+F5');
      await showOccurrence(pinnedOccurrence);
      await appearance(presentRoot, 'pinned').waitFor();
      await screen('edit-pages-pinned-presenter');
      await stopPresenting();
      await presentMenu().click();
      await screen('present-menu-1040');
      await editor.locator('[data-hd-present-source-from="current"]').click();
      await showOccurrence(pinnedOccurrence);
      await showTitle(archivedTitle);
      assert.equal(await appearance(presentRoot, 'a').count(), 0);
      assert.equal(await appearance(presentRoot, 'pinned').count(), 0);
      const presenter = editor.locator('[data-hd-presenter]');
      const bounds = await presenter.boundingBox();
      assert.ok(bounds);
      await editor.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height - 3);
      await until(
        async () => (await presenter.getAttribute('data-hd-presenter-controls-visible')) === 'true',
        'Presenter did not reveal its controls when pointing at the bottom.',
      );
      await editor.locator('[data-hd-presenter-notes-toggle]').click();
      assert.match(
        await editor.locator('[data-hd-presenter-note-text]').innerText(),
        /Archived occurrence notes/,
      );
      await screen('source-only-pinned-presenter');
      await stopPresenting();
    },
  );
  await check(
    'PNG includes the selected pinned occurrence and its exact track pixels; source only omits only tracks.',
    async () => {
      const composed = await staticExport('png', 'pinned-composed');
      const source = await staticExport('png', 'pinned-source', true);
      assert.equal(composed.request.includeCut, true);
      assert.notEqual(source.request.includeCut, true);
      for (const { artifact, request } of [composed, source]) {
        assert.equal(request.presentationId, collectionA);
        assert.equal(request.occurrenceId, pinnedOccurrence);
        assert.deepEqual(
          artifact.report.pages.map(({ pageId, occurrenceId, versionId }) => ({
            pageId,
            occurrenceId,
            versionId,
          })),
          [{ pageId: first.pageId, occurrenceId: pinnedOccurrence, versionId: version.versionId }],
        );
      }
      assert.equal(composed.artifact.report.cut, true);
      assert.equal(source.artifact.report.cut, undefined);
      log.composedPNG = await imageEvidence('pinned-composed', cutX + 0.025);
      const sourceColor = await pixel(
        await fs.readFile(path.join(evidence, 'pinned-source.png')),
        cutX + 0.025,
        0.8,
      );
      assert.ok(!approximately(sourceColor, aRGB));
      log.sourcePNG = sourceColor;
    },
  );
  await check(
    'PPTX keeps exact live/pinned order and editable track layers; PDF keeps hidden-page scope.',
    async () => {
      const pptx = await staticExport('pptx', 'conference-composed');
      const files = unzipSync(await fs.readFile(pptx.artifact.file));
      const firstSlide = strFromU8(files['ppt/slides/slide1.xml']);
      const secondSlide = strFromU8(files['ppt/slides/slide2.xml']);
      assert.equal(files['ppt/slides/slide3.xml'], undefined);
      assert.match(firstSlide, /CONFERENCE TRACK/);
      assert.match(firstSlide, /Synthetic notes: current source/);
      assert.doesNotMatch(firstSlide, /PINNED ONLY|MAIN TRACK|LAB TRACK/);
      assert.match(secondSlide, /PINNED ONLY/);
      assert.match(secondSlide, /Start with one change you can verify/);
      assert.match(secondSlide, /CONFERENCE TRACK/);
      assert.equal(pptx.artifact.report.cut, true);
      const pdf = await staticExport('pdf', 'conference-with-hidden', false, true);
      assert.equal(pdf.request.includeHidden, true);
      assert.equal(pdf.artifact.report.cut, true);
      const text = await fs.readFile(pdf.artifact.file, 'latin1');
      assert.match(text, /^%PDF-/);
      assert.equal(text.match(/\/Type \/Page\b/g).length, 3);
    },
  );
  await check(
    'Selecting a hidden slide for MP4 includes its saved track in the actual encoded frame.',
    async () => {
      await thumbnail(hiddenOccurrence).click();
      await openExport('mp4');
      assert.equal(await cutChoice().inputValue(), 'with-tracks');
      await dialog().getByRole('combobox').nth(1).selectOption('page');
      await dialog().locator('input[type=number]').first().fill('0.1');
      const artifact = await completedExport('mp4');
      assert.equal(artifact.report.presentationId, collectionA);
      assert.equal(artifact.report.cut, true);
      assert.equal(artifact.report.plan.segments.length, 1);
      assert.equal(artifact.report.plan.segments[0].occurrenceId, hiddenOccurrence);
      assert.equal(artifact.report.audio, false);
      const ffmpeg = process.env.HUANDENG_FFMPEG ?? 'ffmpeg';
      const { stdout: frame } = await execute(
        ffmpeg,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          artifact.file,
          '-frames:v',
          '1',
          '-f',
          'image2pipe',
          '-vcodec',
          'png',
          '-threads',
          '1',
          'pipe:1',
        ],
        { encoding: 'buffer', windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024 },
      );
      const rgba = await pixel(frame, cutX + 0.025, 0.8);
      assert.ok(approximately(rgba, aRGB, 12), `MP4 encoded track color differed: ${rgba}`);
      await fs.writeFile(path.join(evidence, 'hidden-clip-first-frame.png'), frame);
      await fs.copyFile(artifact.file, path.join(evidence, 'hidden-occurrence-with-tracks.mp4'));
      log.hiddenMP4 = rgba;
      await closeExport();
    },
  );
  await check('The main sequence and a second talk never pick up Conference tracks.', async () => {
    await selector().selectOption(collectionB);
    await thumbnail(bOccurrence).waitFor();
    await editor.keyboard.press('F5');
    await showOccurrence(bOccurrence);
    await appearance(presentRoot, 'b').waitFor();
    assert.equal(await appearance(presentRoot, 'a').count(), 0);
    assert.equal(await appearance(presentRoot, 'source').count(), 0);
    await stopPresenting();
    await selector().selectOption({ value: '' });
    await until(
      async () => (await thumbnail(first.pageId).isVisible()) && (await presentMenu().isEnabled()),
      'The main collection was not ready for its output.',
    );
    await editor.keyboard.press('F5');
    await showTitle(openingTitle);
    await appearance(presentRoot, 'source').waitFor();
    assert.equal(await appearance(presentRoot, 'b').count(), 0);
    assert.equal(await appearance(presentRoot, 'a').count(), 0);
    await stopPresenting();
  });
  await check(
    'Project ZIP preserves both original pages, their pinned history, and all saved tracks.',
    async () => {
      await selector().selectOption(collectionA);
      await thumbnail(pinnedOccurrence).waitFor();
      await openExport('zip');
      assert.equal(await cutChoice().count(), 0);
      const archive = await completedExport('zip');
      assert.equal(archive.report.format, 'zip');
      const bytes = await fs.readFile(archive.file);
      const zipped = unzipSync(bytes);
      const metadataName = Object.keys(zipped).find((name) =>
        /(?:^|\/)\.huandeng\/project\.json$/.test(name),
      );
      assert.ok(metadataName);
      const zippedMetadata = JSON.parse(strFromU8(zipped[metadataName]));
      assert.deepEqual(zippedMetadata.cutSheets, savedMetadata.cutSheets);
      assert.deepEqual(zippedMetadata.project, savedMetadata.project);
      assert.ok(Object.keys(zipped).some((name) => name.includes(version.versionId.split(':')[1])));
      await fs.writeFile(path.join(evidence, 'untouched-project.zip'), bytes);
      await closeExport();
      for (const [index, file] of sourcePaths.entries())
        assert.deepEqual(
          await fs.readFile(file),
          savedBytes[index],
          `Outputs never rewrite original project data: ${file}`,
        );
    },
  );
  await check(
    'Switching during a pending presentation fetch does not launch the previous talk.',
    async () => {
      await selector().selectOption(collectionA);
      await thumbnail(pinnedOccurrence).waitFor();
      await until(() => presentMenu().isEnabled(), 'The current talk was not ready to present.');
      let continueFetch;
      const hold = new Promise((resolve) => {
        continueFetch = resolve;
      });
      let touched;
      const intercepted = new Promise((resolve) => {
        touched = resolve;
      });
      const url = `**/__pptd/presentations/${collectionA}`;
      await editor.route(url, async (route) => {
        touched();
        await hold;
        await route.continue();
      });
      try {
        await editor.keyboard.press('F5');
        await Promise.race([
          intercepted,
          delay(6000).then(() => {
            throw new Error('Presenter never resolved its current sequence.');
          }),
        ]);
        await selector().selectOption(collectionB);
        await thumbnail(bOccurrence).waitFor();
        const returned = editor.waitForResponse((r) =>
          r.url().endsWith(`/presentations/${collectionA}`),
        );
        continueFetch();
        await returned;
        await delay(400);
        assert.equal(await editor.locator('[data-hd-presenter]').count(), 0);
        await editor.keyboard.press('F5');
        await showOccurrence(bOccurrence);
        await appearance(presentRoot, 'b').waitFor();
        await stopPresenting();
      } finally {
        continueFetch();
        await editor.unroute(url);
      }
    },
  );
  await check(
    'A changed fixed version stops a queued single-page export instead of replacing the shown version.',
    async () => {
      await selector().selectOption(collectionA);
      await thumbnail(pinnedOccurrence).waitFor();
      const rejected = await repinDuringOutput(pinnedOccurrence, project);
      assert.equal(rejected.status, 409, JSON.stringify(rejected.body));
      assert.equal(rejected.request.expectedVersionId, version.versionId);
      assert.equal(rejected.request.occurrenceId, pinnedOccurrence);
      log.repinExpectedStatus = rejected.status;
      await openExport('png');
      assert.equal(
        await dialog()
          .getByRole('alert')
          .filter({ hasText: /The selected slide version changed/ })
          .count(),
        0,
        'A newly opened dialog must not carry the failure from the previous, closed export.',
      );
      await closeExport();
    },
  );
  await check(
    'A broken selected talk blocks both outputs, without falling back to the main slides.',
    async () => {
      await apply([{ op: 'page.remove', pageId: first.pageId }]);
      await selector().selectOption(collectionA);
      await editor
        .getByRole('alert')
        .filter({ hasText: /refers to unavailable Main Slide/ })
        .waitFor();
      await until(
        async () => (await presentMenu().isDisabled()) && (await exportButton().isDisabled()),
        'An unavailable talk exposed output commands',
      );
      await editor.keyboard.press('F5');
      assert.equal(await editor.locator('[data-hd-presenter]').count(), 0);
      assert.equal(await dialog().count(), 0);
      await editor
        .getByRole('alert')
        .filter({ hasText: /refers to unavailable Main Slide/ })
        .waitFor();
    },
  );
  await check(
    'The localized menu and dialog show explicit track choices without overflowing at 1040 px.',
    async () => {
      await selector().selectOption(collectionB);
      await thumbnail(bOccurrence).waitFor();
      await editor.evaluate(() => window.huandengDesktop.setLocale('zh-CN'));
      await editor.getByRole('button', { name: '放映菜单' }).click();
      assert.match(await editor.getByRole('menu').innerText(), /含轨道/);
      assert.match(await editor.getByRole('menu').innerText(), /仅原稿/);
      await screen('present-menu-1040-zh');
      await editor.keyboard.press('Escape');
      await editor.getByRole('button', { name: '导出', exact: true }).click();
      await dialog().getByRole('combobox').first().selectOption('png');
      assert.match(await cutChoice().innerText(), /含轨道/);
      assert.match(await cutChoice().innerText(), /仅原稿/);
      const box = await dialog().boundingBox();
      const viewport = await editor.evaluate(() => innerWidth);
      assert.ok(box && box.x >= 0 && box.x + box.width <= viewport + 1);
      await screen('export-scope-1040-zh');
      await cutChoice().selectOption('source-only');
      assert.equal(await cutChoice().inputValue(), 'source-only');
      await screen('export-source-1040-zh');
      await closeExport();
    },
  );
  assert.deepEqual(log.pageErrors, []);
  log.passed = true;
} catch (error) {
  log.error = error.stack;
  if (editor) {
    log.failureUrl = editor.url();
    log.visibleTitle = await title(presentRoot)
      .first()
      .textContent({ timeout: 550 })
      .catch(() => null);
    log.alerts = await editor
      .getByRole('alert')
      .allTextContents()
      .catch(() => []);
    await editor.screenshot({ path: path.join(evidence, 'failure.png') }).catch(() => {});
  }
  process.exitCode = 1;
} finally {
  await app?.close().catch(() => {});
  await fs.writeFile(path.join(evidence, 'result.json'), JSON.stringify(log, null, 2));
  console.log(JSON.stringify(log, null, 2));
}
