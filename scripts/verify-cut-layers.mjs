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
import { inflateSync } from 'node:zlib';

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
const evidence = path.join(root, '.verification', `cut-layers-${randomUUID()}`);
const profile = path.join(evidence, 'profile');
await fs.mkdir(profile, { recursive: true });
await fs.writeFile(path.join(profile, 'preferences.json'), JSON.stringify({ uiLocale: 'en' }));
const entry = await openableFixture();
const projectRoot = path.dirname(entry);
const metadataPath = path.join(projectRoot, '.huandeng/project.json');
const env = {
  ...process.env,
  HUANDENG_DESKTOP_DATA_DIR: profile,
  HUANDENG_RUNTIME_DIR: path.join(evidence, 'runtime'),
};
delete env.ELECTRON_RUN_AS_NODE;
delete env.HUANDENG_DEV_SERVER;
delete env.HUANDENG_URL;

const sequenceId = 'cut-layer-check';
const preview = '[data-hd-cut-preview] [data-pptd-page]';
const report = {
  passed: false,
  executable,
  sourceProbe,
  entry,
  checks: [],
  errors: [],
  transactions: [],
  frames: [],
};
let app;
let editor;

async function openableFixture() {
  for (let candidate = 0; candidate < 12; candidate++) {
    const entry = await createProject(path.join(evidence, `Cut Layers 合成 ${candidate}.pptd`), {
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

function colorFrame(color) {
  let bits = 0;
  let offset = 0;
  const bytes = [];
  for (const code of [...Array.from({ length: 64 }, () => [4, color]).flat(), 5]) {
    bits |= code << offset;
    offset += 3;
    while (offset >= 8) {
      bytes.push(bits & 255);
      bits >>= 8;
      offset -= 8;
    }
  }
  if (offset) bytes.push(bits);
  return [
    0x21,
    0xf9,
    4,
    0x04,
    35,
    0,
    0,
    0,
    0x2c,
    0,
    0,
    0,
    0,
    8,
    0,
    8,
    0,
    0,
    2,
    bytes.length,
    ...bytes,
    0,
  ];
}
const gif = Buffer.concat([
  Buffer.from('GIF89a', 'ascii'),
  Buffer.from([8, 0, 8, 0, 0x80, 0, 0, 225, 8, 24, 19, 55, 232, 0x21, 0xff, 11]),
  Buffer.from('NETSCAPE2.0', 'ascii'),
  Buffer.from([3, 1, 0, 0, 0, ...colorFrame(0), ...colorFrame(1), 0x3b]),
]);
const gifName = 'two-color-loop.gif';
await fs.writeFile(path.join(evidence, gifName), gif);

function screenshotRgb(png) {
  assert.equal(png.subarray(1, 4).toString('ascii'), 'PNG');
  assert.equal(png.readUInt32BE(16), 1);
  assert.equal(png.readUInt32BE(20), 1);
  assert.equal(png[24], 8);
  assert.ok([2, 6].includes(png[25]));
  const chunks = [];
  for (let i = 8; i + 12 <= png.length; ) {
    const length = png.readUInt32BE(i);
    if (png.subarray(i + 4, i + 8).toString('ascii') === 'IDAT')
      chunks.push(png.subarray(i + 8, i + 8 + length));
    i += length + 12;
  }
  return [...inflateSync(Buffer.concat(chunks)).subarray(1, 4)];
}

async function until(read, failure, timeout = 15000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await read();
    if (value) return value;
    if (Date.now() >= deadline) throw new Error(failure);
    await delay(75);
  }
}
async function check(label, action) {
  await action();
  report.checks.push(label);
  process.stdout.write(`PASS ${label}\n`);
}
async function cli(...args) {
  const { stdout } = await execute(executable, [cliFile, '--entry', entry, ...args], {
    cwd: evidence,
    env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
    timeout: 30000,
    windowsHide: true,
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
      deckId: snapshot.deckId,
      actor: 'cut-layer-test-setup',
      expected: { metadata: snapshot.metadataRevision, manifest: snapshot.manifestRevision },
      operations,
    }),
  );
  const previewed = await cli('preview', request);
  assert.equal((await cli('apply', request, '--preview-hash', previewed.previewHash)).ok, true);
}
async function start() {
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
        .find((page) => /\/huandeng(?:\?|$)/.test(page.url())),
    'Missing native Editor view',
  );
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1040, 680));
  editor.setDefaultTimeout(12000);
  editor.on('pageerror', (error) => report.errors.push(error.message));
  editor.on('request', (request) => {
    if (!request.url().endsWith('/__pptd/transactions') || !request.postData()) return;
    const body = JSON.parse(request.postData());
    if (body.operations?.some((operation) => operation.op === 'cut.replace'))
      report.transactions.push({ expected: body.expected, requestId: body.requestId });
  });
  await editor.locator('[data-hd-workbench-mode="cut"]').waitFor();
}
async function readMetadata() {
  return JSON.parse(await fs.readFile(metadataPath, 'utf8'));
}
async function readSheet() {
  return (await readMetadata()).cutSheets?.find((item) => item.sequenceId === sequenceId);
}
async function importedLayer() {
  const sheet = await readSheet();
  for (const group of sheet?.groups ?? []) {
    const layer = group.layers.find((item) => item.element.sourceName === gifName);
    if (layer) return { group, layer };
  }
  return null;
}
async function openCut() {
  if ((await editor.locator('[data-hd-editor]').getAttribute('data-hd-workbench')) !== 'cut')
    await editor.locator('[data-hd-workbench-mode="cut"]').click();
  await editor.locator('.hd-collection-select').selectOption(sequenceId);
  await editor.locator(preview).waitFor();
}
async function selectOccurrence(occurrenceId) {
  const card = editor.locator(`[data-hd-cut-entry=${JSON.stringify(occurrenceId)}]`);
  await card.click();
  await until(
    async () => (await card.getAttribute('aria-pressed')) === 'true',
    `Did not select ${occurrenceId}`,
  );
}
async function chooseLayer(groupId, layerId) {
  const child = editor.locator(`[data-hd-cut-layer=${JSON.stringify(layerId)}]`);
  if (!(await child.isVisible())) {
    const group = (await readSheet())?.groups.find((item) => item.id === groupId);
    assert.ok(group);
    await editor.getByRole('button', { name: group.title, exact: true }).click();
  }
  await child.click();
}
function projectedLayerNode(groupId, layerId, frame = preview) {
  const id = `hd-cut:${groupId.length}:${groupId}:${layerId}`;
  return editor.locator(`${frame} [data-hd-element-id=${JSON.stringify(id)}]`);
}
async function expectX(node, fraction, tolerance = 0.01) {
  await until(
    async () => {
      const slide = await editor.locator(preview).boundingBox();
      const item = await node.boundingBox();
      return slide && item && Math.abs((item.x - slide.x) / slide.width - fraction) < tolerance;
    },
    `Expected rendered layer at ${fraction * 100}% of the slide width`,
  );
}
async function editX(scope, fraction, verify) {
  await editor.locator(`[data-hd-cut-edit-scope="${scope}"]`).click();
  const geometry = editor.locator('[data-hd-cut-geometry="x"]');
  await geometry.fill(String(fraction * 100));
  await geometry.press('Enter');
  await until(verify, `The ${scope} X change was not saved`);
}

try {
  await start();
  const snapshot = await cli('inspect');
  const [first, second] = snapshot.pages;
  const sourceFiles = [entry, ...snapshot.pages.map((item) => path.join(projectRoot, item.path))];
  const sourceBytes = await Promise.all(sourceFiles.map((file) => fs.readFile(file)));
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
            id: sequenceId,
            title: 'Cut layer repeat',
            story,
            items: [
              { id: 'start', kind: 'page', pageId: first.pageId, notes: 'Opening note' },
              { id: 'sample', kind: 'page', pageId: second.pageId },
              {
                id: 'return',
                kind: 'page',
                pageId: first.pageId,
                notes: 'Independent repeat note',
              },
            ],
          },
        ],
      },
    },
  ]);
  const baseMetadata = await readMetadata();
  const opening = `${sequenceId}:start:${first.pageId}`;
  const middle = `${sequenceId}:sample:${second.pageId}`;
  const repeat = `${sequenceId}:return:${first.pageId}`;
  let ids;
  await check(
    'An imported project asset becomes a native Cut layer without rewriting the source slide.',
    async () => {
      await openCut();
      await selectOccurrence(opening);
      if (!(await editor.locator('[data-hd-cut-upload]').count()))
        await editor.locator('[data-hd-cut-add]').click();
      await editor.locator('[data-hd-cut-upload]').setInputFiles(path.join(evidence, gifName));
      const item = await until(
        importedLayer,
        'The GIF layer was not written through the shared writer',
      );
      ids = { group: item.group.id, layer: item.layer.id, asset: item.layer.element.src };
      assert.equal(item.layer.element.elementType, 'image');
      assert.deepEqual(await fs.readFile(path.join(projectRoot, ids.asset)), gif);
      await projectedLayerNode(ids.group, ids.layer).waitFor();
    },
  );
  const node = () => projectedLayerNode(ids.group, ids.layer);
  await check(
    'The real Editor canvas paints both frames of a GIF placed on the common layer lane.',
    async () => {
      const colors = new Set();
      await until(
        async () => {
          const box = await node().boundingBox();
          if (!box) return false;
          const png = await editor.screenshot({
            clip: {
              x: Math.floor(box.x + box.width / 2),
              y: Math.floor(box.y + box.height / 2),
              width: 1,
              height: 1,
            },
            scale: 'css',
            animations: 'allow',
          });
          const [r, g, b] = screenshotRgb(png);
          const color =
            r > 190 && g < 80 && b < 80 ? 'red' : b > 190 && r < 80 && g < 80 ? 'blue' : null;
          if (color && !colors.has(color)) {
            colors.add(color);
            report.frames.push({ color, rgb: [r, g, b] });
            await fs.writeFile(path.join(evidence, `gif-${color}-pixel.png`), png);
          }
          return colors.size === 2;
        },
        'The real canvas never painted both GIF colors',
        5000,
      );
    },
  );
  await check(
    'Shared position, span and occurrence overrides resolve by identity; reset follows the span again.',
    async () => {
      await selectOccurrence(opening);
      await chooseLayer(ids.group, ids.layer);
      await editor.locator('select[data-hd-cut-scope]').selectOption('range');
      await editor.getByLabel('First track page', { exact: true }).selectOption(opening);
      await editor.getByLabel('Last track page', { exact: true }).selectOption(middle);
      await until(async () => {
        const scope = (await importedLayer())?.group.scope;
        return scope?.kind === 'range' && scope.from === opening && scope.to === middle;
      }, 'The Cut layer range did not save');
      await editX(
        'shared',
        0.42,
        async () => (await importedLayer())?.layer.element.bounds[0] === 0.42,
      );
      await expectX(node(), 0.42);
      await editX('span', 0.52, async () =>
        (await importedLayer())?.group.spans?.some(
          (span) => span.layers[ids.layer]?.bounds?.x === 0.52,
        ),
      );
      await expectX(node(), 0.52);
      await selectOccurrence(middle);
      await expectX(node(), 0.52);
      await chooseLayer(ids.group, ids.layer);
      await editX('page', 0.62, async () =>
        (await importedLayer())?.group.overrides?.some(
          (override) =>
            override.occurrenceId === middle && override.layers[ids.layer]?.bounds?.x === 0.62,
        ),
      );
      await expectX(node(), 0.62);
      await selectOccurrence(opening);
      await expectX(node(), 0.52);
      await selectOccurrence(middle);
      await chooseLayer(ids.group, ids.layer);
      await editor.locator('[data-hd-cut-edit-scope="page"]').click();
      await editor.locator('[data-hd-cut-reset]').click();
      await until(
        async () => !(await importedLayer())?.group.overrides?.length,
        'Local override did not reset',
      );
      await expectX(node(), 0.52);
      await selectOccurrence(repeat);
      await node().waitFor({ state: 'hidden' });
      await selectOccurrence(opening);
      await editor.screenshot({ path: path.join(evidence, 'cut-layer-1040.png') });
    },
  );
  await check(
    'The track edge drags to a repeated pinned appearance and uses native Undo and Redo.',
    async () => {
      await selectOccurrence(opening);
      await chooseLayer(ids.group, ids.layer);
      const end = editor.locator('[data-hd-cut-trim="end"]');
      const box = await end.boundingBox();
      const cell = await end
        .locator('xpath=..')
        .locator('[data-hd-cut-cell]')
        .first()
        .boundingBox();
      assert.ok(box && cell, 'The selected track needs a visible end handle');
      await editor.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await editor.mouse.down();
      await editor.mouse.move(box.x + box.width / 2 + cell.width, box.y + box.height / 2, {
        steps: 8,
      });
      await editor.mouse.up();
      const rangeEnd = async (value) => {
        const scope = (await importedLayer())?.group.scope;
        return scope?.kind === 'range' && scope.from === opening && scope.to === value;
      };
      await until(
        () => rangeEnd(repeat),
        'Dragging the rail end did not cover the last appearance',
      );
      await selectOccurrence(repeat);
      await node().waitFor({ state: 'visible' });
      await editor.locator('[data-hd-cut-preview]').focus();
      await editor.keyboard.press('Control+z');
      await until(() => rangeEnd(middle), 'Cut Undo did not restore the old endpoint');
      await node().waitFor({ state: 'hidden' });
      await editor.keyboard.press('Control+Shift+z');
      await until(() => rangeEnd(repeat), 'Cut Redo did not restore the drag');
      await node().waitFor({ state: 'visible' });
      await end.focus();
      await editor.keyboard.press('ArrowLeft');
      await until(() => rangeEnd(middle), 'The Cut end handle is not keyboard editable');
      await node().waitFor({ state: 'hidden' });
    },
  );
  await check(
    'A native page-number layer follows the appearance, not the base slide number.',
    async () => {
      await selectOccurrence(opening);
      await editor.locator('[data-hd-cut-add]').click();
      await editor.locator('[data-hd-cut-preset="number"]').click();
      const bound = await until(async () => {
        const sheet = await readSheet();
        for (const group of sheet?.groups ?? []) {
          const layer = group.layers.find((item) => ['number', 'fraction'].includes(item.binding));
          if (layer) return { group, layer };
        }
        return null;
      }, 'The native page-number binding was not saved');
      const node = projectedLayerNode(bound.group.id, bound.layer.id);
      const position = (index) =>
        bound.layer.binding === 'fraction' ? `${index} / 3` : String(index);
      await until(
        async () => (await node.innerText()).trim() === position(1),
        'First appearance has the wrong page number',
      );
      await selectOccurrence(middle);
      await until(
        async () => (await node.innerText()).trim() === position(2),
        'Second appearance has the wrong page number',
      );
    },
  );
  await check(
    'Canvas movement applies to the selected scope and F6 reaches its Inspector.',
    async () => {
      await selectOccurrence(opening);
      await chooseLayer(ids.group, ids.layer);
      await editor.locator('[data-hd-cut-edit-scope="page"]').click();
      const move = editor.locator('[data-hd-cut-move]');
      await move.focus();
      await editor.keyboard.press('F6');
      assert.equal(
        await editor.evaluate(() =>
          document.activeElement
            ?.closest('[data-hd-focus-region]')
            ?.getAttribute('data-hd-focus-region'),
        ),
        'cut-inspector',
      );
      await editor.keyboard.press('Shift+F6');
      assert.equal(await move.evaluate((node) => document.activeElement === node), true);
      await editor.keyboard.press('ArrowRight');
      await until(
        async () =>
          (await importedLayer())?.group.overrides?.some(
            (override) =>
              override.occurrenceId === opening && override.layers[ids.layer]?.bounds?.x === 0.525,
          ),
        'The canvas keyboard move did not commit a 0.5% page-local change',
      );
      await expectX(node(), 0.525, 0.0015);
      await selectOccurrence(middle);
      await expectX(node(), 0.52, 0.0015);
      await selectOccurrence(opening);
      await editor.locator('[data-hd-cut-reset]').click();
      await until(
        async () => !(await importedLayer())?.group.overrides?.length,
        'The keyboard move override did not reset',
      );
      await expectX(node(), 0.52, 0.0015);
    },
  );
  await check(
    'The reopened Editor finds the same Cut layer bytes, scope, and saved geometry.',
    async () => {
      await app.close();
      app = null;
      await start();
      await openCut();
      await selectOccurrence(opening);
      await expectX(node(), 0.52);
      await selectOccurrence(repeat);
      await node().waitFor({ state: 'hidden' });
      for (const [index, file] of sourceFiles.entries())
        assert.deepEqual(await fs.readFile(file), sourceBytes[index]);
      const latestMetadata = await readMetadata();
      assert.deepEqual(latestMetadata.project, baseMetadata.project);
      assert.deepEqual(latestMetadata.slides, baseMetadata.slides);
      assert.deepEqual(await fs.readFile(path.join(projectRoot, ids.asset)), gif);
      assert.ok(report.transactions.length >= 4);
      for (const item of report.transactions) assert.match(item.expected.metadata, /^sha256:/);
    },
  );
  await check(
    'The native Presenter uses the Cut projection when starting from this workbench.',
    async () => {
      await selectOccurrence(opening);
      await editor.keyboard.press('Shift+F5');
      const presenter = editor.locator('[data-hd-presenter]');
      const display = projectedLayerNode(ids.group, ids.layer, '[data-hd-presenter-slide]');
      await display.waitFor();
      await editor.screenshot({ path: path.join(evidence, 'cut-layer-presenter.png') });
      await editor.keyboard.press('Escape');
      await presenter.waitFor({ state: 'hidden' });
      await expectX(node(), 0.52);
    },
  );
  await check(
    'Appearance membership and a layer adjustment interval remain independent on repeated references.',
    async () => {
      await selectOccurrence(opening);
      await chooseLayer(ids.group, ids.layer);
      const before = (await importedLayer()).group;
      await editor.locator('[data-hd-cut-edit-scope="span"]').click();
      await editor.getByLabel('Adjustment last page', { exact: true }).selectOption(repeat);
      await until(
        async () => (await importedLayer()).group.spans.some((span) => span.to === repeat),
        'The independent layer adjustment interval did not save',
      );
      const adjusted = (await importedLayer()).group;
      assert.deepEqual(adjusted.scope, before.scope);
      assert.equal(
        await editor.locator('[data-hd-cut-inspector] select[data-hd-cut-scope]').count(),
        0,
      );
      await editor.locator('[data-hd-cut-axis] select[data-hd-cut-scope]').selectOption('pages');
      await until(
        async () => (await importedLayer()).group.scope.kind === 'pages',
        'Track did not enter designated appearances',
      );
      const row = editor.locator('[data-hd-cut-row]').filter({
        has: editor.locator('[data-hd-cut-track][aria-pressed="true"]'),
      });
      const inRow = (id) =>
        row.locator(`[data-hd-cut-cell=${JSON.stringify(id)}] [data-hd-cut-membership]`);
      await inRow(repeat).click();
      await until(async () => {
        const scope = (await importedLayer()).group.scope;
        return (
          scope.kind === 'pages' &&
          scope.occurrenceIds.includes(opening) &&
          scope.occurrenceIds.includes(repeat)
        );
      }, 'Adding the pinned repeat failed or replaced the live appearance');
      assert.equal(
        await editor
          .locator('[data-hd-cut-entry][aria-pressed="true"]')
          .getAttribute('data-hd-cut-entry'),
        opening,
      );
      await selectOccurrence(repeat);
      await expectX(node(), 0.52);
      await inRow(repeat).click();
      await until(async () => {
        const scope = (await importedLayer()).group.scope;
        return (
          scope.kind === 'pages' &&
          scope.occurrenceIds.length === 1 &&
          scope.occurrenceIds[0] === opening
        );
      }, 'Removing a pinned repeat changed a different appearance');
      await node().waitFor({ state: 'hidden' });
      assert.deepEqual((await importedLayer()).group.spans, adjusted.spans);
      await selectOccurrence(opening);
      await expectX(node(), 0.52);
    },
  );
  await check('The Cut layer Inspector localizes without changing the saved layer.', async () => {
    await chooseLayer(ids.group, ids.layer);
    await editor.getByLabel('Track name', { exact: true }).waitFor();
    await editor.evaluate(async () => {
      await window.huandengDesktop.setLocale('zh-CN');
      await window.huandengDesktop.setTheme('dark');
    });
    await editor.getByLabel('轨道名称', { exact: true }).waitFor();
    await expectX(node(), 0.52);
    await editor.screenshot({ path: path.join(evidence, 'cut-layer-1040-dark-zh.png') });
  });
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
