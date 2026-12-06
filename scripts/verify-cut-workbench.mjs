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
const desktop = path.join(root, 'packages/desktop');
const requireDesktop = createRequire(path.join(desktop, 'package.json'));
const requireCore = createRequire(path.join(root, 'packages/core/package.json'));
const { _electron: electron } = requireCore('playwright');
const { createProject } = requireDesktop('./project.cjs');
const execute = promisify(execFile);
if (!process.argv[2])
  throw new Error('Pass the pinned electron.exe or the exact packaged HUANDENG Editor.exe.');
const executable = path.resolve(process.argv[2]);
const sourceProbe = path.basename(executable).toLowerCase() === 'electron.exe';
const cliFile = sourceProbe
  ? path.join(root, 'packages/core/huandeng.js')
  : path.join(path.dirname(executable), 'resources/app/node_modules/@open-slide/core/huandeng.js');
try {
  await fs.access(cliFile);
} catch (error) {
  throw new Error(`The ${sourceProbe ? 'source' : 'package'} CLI was not found: ${cliFile}`, {
    cause: error,
  });
}
const evidence = path.join(root, '.verification', `cut-workbench-${randomUUID()}`);
const profile = path.join(evidence, 'profile');
await fs.mkdir(profile, { recursive: true });
await fs.writeFile(path.join(profile, 'preferences.json'), JSON.stringify({ uiLocale: 'en' }));
const entry = await openableFixture();
const env = {
  ...process.env,
  HUANDENG_DESKTOP_DATA_DIR: profile,
  HUANDENG_RUNTIME_DIR: path.join(evidence, 'runtime'),
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.HUANDENG_DEV_SERVER;
delete env.HUANDENG_URL;

const report = {
  passed: false,
  executable,
  sourceProbe,
  entry,
  screenshots: [],
  measurements: {},
  errors: [],
};
let app;
let editor;
async function openableFixture() {
  for (let candidate = 0; candidate < 12; candidate++) {
    const entry = await createProject(path.join(evidence, `Cut Desk 合成 ${candidate}.pptd`), {
      template: 'guide',
      locale: 'en',
    });
    const folder = await fs.realpath(path.dirname(entry));
    const key = process.platform === 'win32' ? folder.toLowerCase() : folder;
    const hash = createHash('sha256').update(key).digest('hex');
    const port = 20000 + (parseInt(hash.slice(0, 8), 16) % 40000);
    const available = await new Promise((resolve) => {
      const test = createServer();
      test.once('error', () => resolve(false));
      test.listen({ host: '127.0.0.1', port, exclusive: true }, () =>
        test.close(() => resolve(true)),
      );
    });
    if (available) return entry;
  }
  throw new Error('Windows left no writer lock port for the synthetic Cut fixture.');
}
async function cli(...args) {
  const result = await execute(executable, [cliFile, '--entry', entry, ...args], {
    cwd: evidence,
    env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
    timeout: 30000,
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });
  return JSON.parse(result.stdout);
}
async function until(read, failure) {
  for (let retry = 0; retry < 150; retry++) {
    const result = await read();
    if (result) return result;
    await delay(100);
  }
  throw new Error(failure);
}
async function screenshot(name, selector, minimum) {
  const canvas = editor.locator(selector);
  await canvas.waitFor();
  await until(
    async () => {
      const bounds = await canvas.boundingBox();
      return bounds?.width >= minimum[0] && bounds.height >= minimum[1];
    },
    `Canvas ${name} is too small: ${JSON.stringify(await canvas.boundingBox())}`,
  );
  report.measurements[name] = await canvas.boundingBox();
  report.screenshots.push(name);
  await editor.screenshot({ path: path.join(evidence, `${name}.png`) });
}
const editCanvas = '[data-hd-editor-canvas] [data-pptd-page]';
const cutCanvas = '[data-hd-cut-preview] [data-pptd-page]';
try {
  app = await electron.launch({
    executablePath: executable,
    args: [...(sourceProbe ? [desktop] : []), '--entry', entry],
    cwd: evidence,
    env,
  });
  editor = await until(
    () =>
      app
        .context()
        .pages()
        .find((page) => new URL(page.url()).pathname === '/huandeng'),
    'Missing native Editor view',
  );
  const nativeWindow = await app.browserWindow(editor);
  await nativeWindow.evaluate((win) => win.setSize(1040, 680));
  editor.on('pageerror', (error) => report.errors.push(error.message));
  await screenshot('author-1040', editCanvas, [600, 337]);
  assert.equal(await editor.getByRole('button', { name: 'Save slides', exact: true }).count(), 1);
  const initial = await cli('inspect');
  const [slide, hidden] = initial.pages;
  const archivedTitle = 'Start with one change you can verify';
  const liveTitle = 'Synthetic source title, independent of the pinned occurrence';
  const versionFile = path.join(evidence, 'version.json');
  await fs.writeFile(
    versionFile,
    JSON.stringify({
      requestId: randomUUID(),
      label: 'Frozen source',
      actor: 'human',
      expectedPageRevision: slide.pageRevision,
      expectedMetadataRevision: initial.metadataRevision,
    }),
  );
  const version = await cli('record-version', slide.pageId, versionFile);
  const requestFile = path.join(evidence, 'request.json');
  const live = await cli('inspect');
  const story = { purpose: '', audience: '', takeaway: '' };
  await fs.writeFile(
    requestFile,
    JSON.stringify({
      requestId: randomUUID(),
      actor: 'cut-workbench-fixture',
      deckId: initial.deckId,
      expected: {
        metadata: live.metadataRevision,
        manifest: live.manifestRevision,
        pages: { [hidden.pageId]: hidden.pageRevision, [slide.pageId]: slide.pageRevision },
      },
      operations: [
        {
          op: 'element.patch',
          pageId: slide.pageId,
          elementId: 'title',
          set: { 'content.text': liveTitle },
        },
        { op: 'metadata.patch', pageId: hidden.pageId, set: { hidden: true } },
        {
          op: 'project.replace',
          project: {
            schemaVersion: 1,
            mainStory: story,
            sections: [],
            presentations: [
              {
                id: 'demo',
                title: 'Repeat the example',
                story,
                items: [
                  { id: 'intro', kind: 'page', pageId: slide.pageId, notes: 'First appearance' },
                  { id: 'hidden', kind: 'page', pageId: hidden.pageId },
                  {
                    id: 'recap',
                    kind: 'page',
                    pageId: slide.pageId,
                    notes: 'Second appearance',
                    versionId: version.versionId,
                  },
                ],
              },
            ],
          },
        },
      ],
    }),
  );
  const proposal = await cli('preview', requestFile);
  assert.equal((await cli('apply', requestFile, '--preview-hash', proposal.previewHash)).ok, true);
  const revisions = async () => {
    const current = await cli('inspect');
    return {
      metadata: current.metadataRevision,
      manifest: current.manifestRevision,
      pages: current.pages.map((item) => item.pageRevision),
    };
  };
  const before = await revisions();
  await editor.locator('[data-hd-workbench-mode="cut"]').click();
  await screenshot('cut-main-1040', cutCanvas, [520, 292]);
  assert.equal(await editor.locator('[data-hd-cut-entry]').count(), 3);
  assert.equal(await editor.locator('[data-hd-editor-canvas]:visible').count(), 0);
  await editor.locator('.hd-collection-select').selectOption('demo');
  const firstRef = editor.locator(`[data-hd-cut-entry="demo:intro:${slide.pageId}"]`);
  const lastRef = editor.locator(`[data-hd-cut-entry="demo:recap:${slide.pageId}"]`);
  await firstRef.focus();
  await editor.keyboard.press('End');
  await until(
    async () => (await lastRef.getAttribute('aria-pressed')) === 'true',
    'Cut axis did not land on the pinned occurrence',
  );
  assert.equal(
    await editor.locator('[data-hd-cut-pinned-source]').textContent(),
    'Pinned source version',
  );
  assert.equal(await editor.locator('[data-hd-save-status]').textContent(), 'Tracks saved');
  assert.equal(await editor.getByRole('button', { name: 'Save slides', exact: true }).count(), 0);
  assert.equal(await editor.locator('[data-hd-project-checkpoint]').isEnabled(), true);
  assert.equal(await lastRef.evaluate((node) => document.activeElement === node), true);
  await editor.keyboard.press('F6');
  assert.equal(await lastRef.evaluate((node) => document.activeElement === node), false);
  await editor.keyboard.press('Shift+F6');
  assert.equal(await lastRef.evaluate((node) => document.activeElement === node), true);
  await editor.keyboard.press('Delete');
  await editor.keyboard.press('Control+m');
  await editor.keyboard.press('Control+z');
  await screenshot('cut-pinned-1040', cutCanvas, [520, 292]);
  const clock = editor.locator('[data-hd-slide-history-trigger]');
  const inPlace = await editor.locator('[data-hd-cut-desk]').elementHandle();
  await clock.click();
  const history = editor.locator('[data-hd-cut-history]');
  await history.waitFor();
  await history
    .locator(`[data-hd-version=${JSON.stringify(version.versionId)}][aria-pressed="true"]`)
    .waitFor();
  assert.ok(await history.locator('[data-hd-restore-version]').isDisabled());
  assert.ok(inPlace && (await inPlace.evaluate((element) => element.isConnected)));
  await editor.keyboard.press('Escape');
  await history.waitFor({ state: 'hidden' });
  await until(
    () => clock.evaluate((node) => node === document.activeElement),
    'Closing pinned history lost the history trigger focus',
  );
  assert.ok(await inPlace.evaluate((element) => element.isConnected));
  assert.equal(await lastRef.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await revisions(), before, 'Inspecting the pinned source changed the project');
  await editor.getByRole('button', { name: 'Edit source slide', exact: true }).click();
  await editor.locator(editCanvas).waitFor();
  await until(
    async () => (await editor.locator('.hd-collection-select').inputValue()) === '',
    'Edit source did not return to Main Slides',
  );
  await editor.locator('[data-hd-workbench-mode="cut"]').click();
  await until(
    async () => (await lastRef.getAttribute('aria-pressed')) === 'true',
    'Cut Desk lost the exact occurrence on return from source',
  );
  await editor.evaluate(async () => {
    await window.huandengDesktop.setLocale('zh-CN');
    await window.huandengDesktop.setTheme('dark');
  });
  await editor.getByRole('button', { name: '剪辑台', exact: true }).waitFor();
  await until(
    async () => (await editor.locator('[data-hd-save-status]').textContent()) === '轨道已保存',
    'Pinned source still implies a read-only project in Chinese',
  );
  await screenshot('cut-1040-dark-zh', cutCanvas, [520, 292]);
  await nativeWindow.evaluate((win) => win.setSize(1520, 960));
  await until(
    async () => (await editor.evaluate(() => innerWidth)) === 1520,
    'Wider Cut Desk viewport did not settle',
  );
  await screenshot('cut-1520-dark-zh', cutCanvas, [700, 394]);
  assert.deepEqual(await revisions(), before);

  await editor.evaluate(async () => {
    await window.huandengDesktop.setLocale('en');
    await window.huandengDesktop.setTheme('light');
  });
  await nativeWindow.evaluate((win) => win.setSize(1040, 680));
  await until(() => editor.evaluate(() => innerWidth === 1040), 'History viewport did not settle');
  await firstRef.click();
  const preview = editor.locator(cutCanvas);
  const previewText = async (text) => (await preview.textContent())?.includes(text);
  await until(
    () => previewText(liveTitle),
    'Live occurrence did not show its distinct source text',
  );
  const trackData = async () => {
    const metadataFile = path.join(path.dirname(entry), '.huandeng', 'project.json');
    return JSON.parse(await fs.readFile(metadataFile, 'utf8')).cutSheets ?? [];
  };
  await editor.locator('[data-hd-cut-add]').click();
  await editor.locator('[data-hd-cut-preset="shape"]').click();
  const selectedTrack = editor.locator('[data-hd-cut-track][aria-pressed="true"]');
  const selectedLayer = editor.locator('[data-hd-cut-layer][aria-pressed="true"]');
  await selectedLayer.waitFor();
  const beforeHistory = await revisions();
  const beforeTracks = await trackData();
  assert.equal(beforeTracks.find((sheet) => sheet.sequenceId === 'demo')?.groups.length, 1);
  const trackTitle = await selectedTrack.getAttribute('title');
  const layerId = await selectedLayer.getAttribute('data-hd-cut-layer');
  const liveHistoryDesk = await editor.locator('[data-hd-cut-desk]').elementHandle();
  await clock.click();
  await history.waitFor();
  const liveName = history.getByRole('textbox').first();
  assert.equal(
    await liveName.isEnabled(),
    true,
    'Writable live source inside Cut Desk disables the version-name input',
  );
  const named = 'Native source checkpoint';
  await liveName.fill(named);
  const record = history.getByRole('button', { name: 'Record source version', exact: true });
  assert.ok(await record.isEnabled(), 'Live source record button is not enabled');
  await record.click();
  const namedEntry = history.locator('[data-hd-version]').filter({ hasText: named });
  await namedEntry.waitFor();
  const namedId = await namedEntry.getAttribute('data-hd-version');
  assert.ok(namedId && namedId !== version.versionId);
  report.measurements.sourceHistory = { namedId, pinnedId: version.versionId };
  const restore = history.locator('[data-hd-restore-version]');
  const restoreSelected = async (row, title) => {
    await row.click();
    await until(() => restore.isEnabled(), 'Distinct live checkpoint was not restorable');
    assert.equal((await restore.textContent())?.trim(), 'Restore source slide');
    if (title === archivedTitle) {
      await liveName.fill('Next source checkpoint');
      assert.ok(await record.isEnabled());
      await until(
        () => history.evaluate((node) => getComputedStyle(node).opacity === '1'),
        'History dialog did not settle',
      );
      await editor.screenshot({ path: path.join(evidence, 'cut-live-history-1040.png') });
      await liveName.clear();
    }
    await restore.click();
    await until(() => previewText(title), 'Restored title did not reach the mounted Cut preview');
    assert.equal(await firstRef.getAttribute('aria-pressed'), 'true');
    assert.ok(await liveHistoryDesk.evaluate((node) => node.isConnected));
    assert.equal(await selectedTrack.getAttribute('title'), trackTitle);
    assert.equal(await selectedLayer.getAttribute('data-hd-cut-layer'), layerId);
  };
  const archive = history.locator(`[data-hd-version=${JSON.stringify(version.versionId)}]`);
  await restoreSelected(archive, archivedTitle);
  await restoreSelected(namedEntry, liveTitle);
  await editor.keyboard.press('Escape');
  await history.waitFor({ state: 'hidden' });
  await until(
    () => clock.evaluate((node) => node === document.activeElement),
    'Live history lost its original clock focus',
  );
  await lastRef.click();
  await until(
    () => previewText(archivedTitle),
    'Pinned occurrence changed when its live source was restored',
  );
  assert.ok(!(await previewText(liveTitle)));
  await clock.click();
  await history.waitFor();
  assert.ok(await history.getByRole('textbox').first().isDisabled());
  assert.ok(await restore.isDisabled());
  await archive.and(history.locator('[aria-pressed="true"]')).waitFor();
  await until(
    () => history.evaluate((node) => getComputedStyle(node).opacity === '1'),
    'Pinned history dialog did not settle',
  );
  await editor.screenshot({ path: path.join(evidence, 'cut-pinned-history-1040.png') });
  await editor.keyboard.press('Escape');
  await history.waitFor({ state: 'hidden' });
  await until(
    () => clock.evaluate((node) => node === document.activeElement),
    'Pinned history lost its original clock focus',
  );
  assert.equal(await lastRef.getAttribute('aria-pressed'), 'true');
  assert.ok(await liveHistoryDesk.evaluate((node) => node.isConnected));
  assert.deepEqual(await trackData(), beforeTracks, 'Restoring source content changed track data');
  const finalSource = await cli('inspect', slide.pageId);
  assert.equal(
    finalSource.data.elements.find((element) => element.elementId === 'title')?.content?.text,
    liveTitle,
    'Restoring the named version did not persist the source title',
  );
  const afterHistory = await revisions();
  assert.deepEqual(
    afterHistory.pages.slice(1),
    beforeHistory.pages.slice(1),
    'An unrelated source page changed',
  );
  report.passed = report.errors.length === 0;
  assert.equal(report.passed, true, report.errors.join('\n'));
} catch (error) {
  report.errors.push(String(error.stack ?? error));
  await editor?.screenshot({ path: path.join(evidence, 'failure.png') }).catch(() => {});
  process.exitCode = 1;
} finally {
  await app?.close().catch(() => {});
  await fs.writeFile(path.join(evidence, 'result.json'), JSON.stringify(report, null, 2));
  process.stdout.write(`${JSON.stringify({ evidence, ...report }, null, 2)}\n`);
}
