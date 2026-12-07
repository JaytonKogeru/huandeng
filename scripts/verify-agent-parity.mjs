import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { captureAcceptanceFailure } from './acceptance-diagnostics.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'packages/core/package.json'));
const { _electron: electron } = require('playwright');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const execute = promisify(execFile);
const executable = path.resolve(process.argv[2] ?? '');
const sourceProbe = process.argv.includes('--source');
const cliFile = sourceProbe
  ? path.join(root, 'packages/core/huandeng.js')
  : path.join(path.dirname(executable), 'resources/app/node_modules/@open-slide/core/huandeng.js');
const build = sourceProbe
  ? {
      productVersion: JSON.parse(
        await fs.readFile(path.join(root, 'packages/desktop/release.json')),
      ).version,
      sourceRevision: (await execute('git', ['rev-parse', 'HEAD'], { cwd: root })).stdout.trim(),
    }
  : JSON.parse(
      await fs.readFile(path.join(path.dirname(executable), 'huandeng-build.json'), 'utf8'),
    );
if (sourceProbe) {
  const status = (await execute('git', ['status', '--porcelain'], { cwd: root })).stdout;
  const diff = (
    await execute('git', ['diff', '--no-ext-diff', '--no-textconv', '--binary', 'HEAD'], {
      cwd: root,
      maxBuffer: 32 * 1024 * 1024,
    })
  ).stdout;
  const untracked = (
    await execute('git', ['ls-files', '--others', '--exclude-standard', '-z'], { cwd: root })
  ).stdout
    .split('\0')
    .filter(Boolean)
    .sort();
  const entries = [];
  for (const relative of untracked)
    entries.push([
      relative,
      createHash('sha256')
        .update(await fs.readFile(path.join(root, relative)))
        .digest('hex'),
    ]);
  build.workingTreeDirty = status.trim().length > 0;
  build.workingTreeFingerprint = createHash('sha256')
    .update(diff)
    .update(JSON.stringify(entries))
    .digest('hex');
}
const evidence = path.join(root, '.verification', 'agent-parity-' + randomUUID());
const profile = path.join(evidence, 'profile');
await fs.mkdir(profile, { recursive: true });
await fs.writeFile(
  path.join(profile, 'preferences.json'),
  JSON.stringify({ uiLocale: 'en', recentProjects: [] }),
);
const environment = {
  ...process.env,
  HUANDENG_DESKTOP_DATA_DIR: profile,
  HUANDENG_RUNTIME_DIR: path.join(evidence, 'runtime'),
};
delete environment.ELECTRON_RUN_AS_NODE;
delete environment.HUANDENG_DEV_SERVER;
delete environment.HUANDENG_URL;
const nodeEnvironment = { ...environment, ELECTRON_RUN_AS_NODE: '1' };
const checks = [],
  errors = [],
  receipts = [];
const report = { passed: false, ...build, sourceProbe, checks, errors, receipts };
let application, agent, page, entry, selectedClient, context, paintState, namedVersion;
async function cli(...args) {
  const { stdout } = await execute(executable, [cliFile, ...args], {
    cwd: evidence,
    env: nodeEnvironment,
    windowsHide: true,
    timeout: 90000,
    maxBuffer: 48 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}
async function until(read, predicate, message, timeout = 45000) {
  const deadline = Date.now() + timeout;
  let value, failure;
  while (Date.now() < deadline) {
    try {
      value = await read();
      if (predicate(value)) return value;
    } catch (error) {
      failure = error;
    }
    await delay(100);
  }
  throw failure ?? new Error(message + ': ' + JSON.stringify(value)?.slice(0, 500));
}
async function call(name, args = {}) {
  const result = await agent.callTool({ name, arguments: args }, undefined, { timeout: 120000 });
  assert.notEqual(result.isError, true, JSON.stringify(result.content).slice(0, 1500));
  return JSON.parse(result.content.find((item) => item.type === 'text').text);
}
async function control(command, options = {}) {
  const envelope = {
    requestId: randomUUID(),
    deckId: context.deckId,
    epoch: context.epoch,
    clientId: selectedClient,
    command,
    ...(options.expected ? { expected: options.expected } : {}),
  };
  let receipt = await call('huandeng_editor', { action: 'execute', request: envelope });
  if (['queued', 'running'].includes(receipt.status))
    receipt = await until(
      () => call('huandeng_editor', { action: 'receipt', requestId: envelope.requestId }),
      (value) => !['queued', 'running'].includes(value.status),
      'Editor command did not settle',
      120000,
    );
  receipts.push({
    requestId: envelope.requestId,
    type: command.type,
    ...(command.command?.op ? { op: command.command.op } : {}),
    status: receipt.status,
    error: receipt.error,
  });
  if (options.allowFailure !== true)
    assert.equal(receipt.status, 'succeeded', JSON.stringify(receipt).slice(0, 1800));
  return { ...receipt, envelope };
}
const state = async () => (await control({ type: 'state.read' })).result;
const snapshot = () => cli('--entry', entry, 'inspect');
async function apply(operations) {
  const source = await snapshot();
  const transaction = {
    requestId: randomUUID(),
    deckId: source.deckId,
    actor: 'functional-parity-acceptance',
    expected: {
      pages: Object.fromEntries(source.pages.map((item) => [item.pageId, item.pageRevision])),
      manifest: source.manifestRevision,
      metadata: source.metadataRevision,
    },
    operations,
  };
  const preview = await call('huandeng_preview', { transaction });
  return call('huandeng_apply', { transaction, previewHash: preview.previewHash });
}
async function paint(command) {
  const readOnly = ['state', 'color.read', 'export'].includes(command.op);
  const receipt = await control({
    type: 'paint',
    command: {
      ...command,
      ...(readOnly ? {} : { expectedPaintRevision: paintState.paintRevision }),
    },
  });
  paintState = receipt.result;
  return paintState;
}
async function check(name, operation) {
  await operation();
  checks.push({ name, passed: true });
  process.stdout.write('PASS ' + name + '\n');
}
async function screenshot(name) {
  await page.screenshot({ path: path.join(evidence, name + '.png') });
}
async function pngFingerprint(base64) {
  return page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(
      await (await fetch('data:image/png;base64,' + base64)).blob(),
    );
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    context.drawImage(bitmap, 0, 0);
    const digest = await crypto.subtle.digest(
      'SHA-256',
      context.getImageData(0, 0, canvas.width, canvas.height).data,
    );
    bitmap.close();
    return {
      width: canvas.width,
      height: canvas.height,
      pixels: Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join(''),
    };
  }, base64);
}
try {
  const created = await cli(
    'init',
    path.join(evidence, '可编程 Project'),
    '--title',
    'Programmatic parity',
  );
  entry = created.entry;
  application = await electron.launch({
    executablePath: executable,
    args: sourceProbe
      ? [path.join(root, 'packages/desktop'), '--entry', entry]
      : ['--entry', entry],
    cwd: evidence,
    env: environment,
    timeout: 60000,
  });
  application
    .context()
    .on('page', (next) => next.on('pageerror', (error) => errors.push(error.message)));
  page = await until(
    () =>
      Promise.resolve(
        application
          .context()
          .pages()
          .find((candidate) => candidate.url().includes('/huandeng')),
      ),
    Boolean,
    'Editor window did not open',
  );
  page.on('pageerror', (error) => errors.push(error.message));
  await page.locator('[data-hd-editor-canvas]').waitFor({ timeout: 60000 });
  const transport = new StdioClientTransport({
    command: executable,
    args: [cliFile, '--entry', entry, 'mcp'],
    cwd: evidence,
    env: nodeEnvironment,
    stderr: 'pipe',
  });
  agent = new Client({ name: 'agent-parity-acceptance', version: '1.0.0' }, { capabilities: {} });
  await agent.connect(transport);
  context = await call('huandeng_context');
  const clients = await until(
    () => call('huandeng_editor', { action: 'clients' }),
    (value) => value.clients.length === 1,
    'Live editor did not register',
  );
  selectedClient = clients.clients[0].clientId;
  const originalPage = context.pages[0].pageId;

  await check(
    'real stdio MCP discovers an explicit live Editor and complete typed schemas',
    async () => {
      const tools = await agent.listTools();
      for (const name of [
        'huandeng_capabilities',
        'huandeng_authoring_plan',
        'huandeng_editor',
        'huandeng_project_action',
      ])
        assert.ok(tools.tools.some((tool) => tool.name === name));
      report.capabilityCounts = (await call('huandeng_capabilities')).counts;
      const capability = await call('huandeng_capabilities', { domain: 'document' });
      assert.ok(capability.operations['cut.replace']);
      assert.ok(capability.operations['page.timeline.set']);
      const live = await state();
      assert.equal(live.clientId, selectedClient);
      assert.equal(live.deckId, context.deckId);
      assert.equal(live.native, true);
    },
  );
  await check(
    'agent transactions, layout planning and real visual selection use one document',
    async () => {
      await apply([
        {
          op: 'element.add',
          pageId: originalPage,
          element: {
            elementId: 'agent-text-a',
            elementType: 'text',
            bounds: [100, 100, 240, 60],
            content: { text: 'Code and people', fontSize: 28, color: '#172554' },
          },
        },
        {
          op: 'element.add',
          pageId: originalPage,
          element: {
            elementId: 'agent-text-b',
            elementType: 'text',
            bounds: [450, 230, 240, 60],
            content: { text: 'One document', fontSize: 24, color: '#0f766e' },
          },
        },
        {
          op: 'page.notes.set',
          pageId: originalPage,
          text: 'This is a real programmatic acceptance fixture.',
        },
      ]);
      const current = await snapshot();
      const plan = await call('huandeng_authoring_plan', {
        requestId: randomUUID(),
        deckId: current.deckId,
        actor: 'parity',
        pageId: originalPage,
        pageRevision: current.pages[0].pageRevision,
        action: {
          kind: 'align',
          elementIds: ['agent-text-a', 'agent-text-b'],
          alignment: 'left',
          reference: 'selection',
        },
      });
      await call('huandeng_apply', {
        transaction: plan.transaction,
        previewHash: plan.preview.previewHash,
      });
      assert.deepEqual(
        (await snapshot()).pages[0].data.elements.map((item) => item.bounds[0]),
        [100, 100],
      );
      const selected = await control({
        type: 'selection.set',
        pageId: originalPage,
        elementIds: ['agent-text-a'],
      });
      assert.deepEqual(selected.state.selectedIds, ['agent-text-a']);
      await screenshot('agent-selection');
    },
  );
  await check(
    'stale expected state is rejected before dispatch and completed requests replay receipts',
    async () => {
      const stale = await control(
        { type: 'selection.set', pageId: originalPage, elementIds: [] },
        { expected: { pageId: 'wrong-page' }, allowFailure: true },
      );
      assert.equal(stale.status, 'failed');
      assert.equal(stale.error.code, 'REVISION_CONFLICT');
      assert.deepEqual((await state()).selectedIds, ['agent-text-a']);
      const first = await control({ type: 'workspace.set', scale: 0.8 });
      const retry = await call('huandeng_editor', { action: 'execute', request: first.envelope });
      assert.equal(retry.completedAt, first.completedAt);
      assert.equal(retry.resultDigest, first.resultDigest);
    },
  );
  await check(
    'actual clipboard copy, paste, Undo and Redo produce verified saved object counts',
    async () => {
      const count = (await snapshot()).pages[0].data.elements.length;
      await control({ type: 'clipboard', action: 'copy' });
      const clipboard = await control({ type: 'clipboard', action: 'read' });
      assert.ok(clipboard.result.json);
      await control({ type: 'clipboard', action: 'paste' });
      await control({ type: 'document.save' });
      assert.equal((await snapshot()).pages[0].data.elements.length, count + 1);
      await control({ type: 'document.history', direction: 'undo' });
      assert.equal((await snapshot()).pages[0].data.elements.length, count);
      await control({ type: 'document.history', direction: 'redo' });
      assert.equal((await snapshot()).pages[0].data.elements.length, count + 1);
    },
  );
  await check(
    'workspace, docks, Notes, preferences and font availability affect the actual UI',
    async () => {
      await control({
        type: 'workspace.set',
        view: 'notes',
        sidebar: 'project',
        navigationWidth: 310,
        inspectorWidth: 320,
      });
      await page.locator('[data-hd-notes-page]').waitFor({ state: 'visible' });
      assert.equal((await state()).workspace.view, 'notes');
      await screenshot('agent-notes');
      await control({
        type: 'preferences.set',
        theme: 'dark',
        appearance: 'classic',
        locale: 'zh-CN',
        snapping: false,
        tabLayout: { orientation: 'vertical', collapsed: false },
      });
      const changed = await state();
      assert.equal(changed.preferences.locale, 'zh-CN');
      assert.equal(changed.preferences.appearance, 'classic');
      assert.equal(changed.preferences.snapping, false);
      const fonts = await control({ type: 'fonts.read' });
      assert.ok(Array.isArray(fonts.result.presets));
      await control({
        type: 'preferences.set',
        theme: 'light',
        appearance: 'glass',
        locale: 'en',
        snapping: true,
        tabLayout: { orientation: 'horizontal', collapsed: false },
      });
      await control({
        type: 'workspace.set',
        view: 'edit',
        sidebar: 'pages',
        inspector: 'properties',
        scale: 'fit',
      });
    },
  );
  await check(
    'Cut sheets remain separately editable and named project checkpoints carry real revisions',
    async () => {
      await apply([
        {
          op: 'cut.replace',
          sheet: {
            schemaVersion: 1,
            sequenceId: null,
            groups: [
              {
                id: 'agent-footer',
                title: 'Programmatic footer',
                scope: { kind: 'all' },
                layers: [
                  {
                    id: 'footer',
                    element: {
                      elementId: 'footer',
                      elementType: 'text',
                      bounds: [0.05, 0.9, 0.9, 0.06],
                      content: { text: 'Shared Cut layer', fontSize: 16 },
                    },
                  },
                ],
              },
            ],
          },
        },
      ]);
      const cut = await call('huandeng_project_action', { action: 'cut.read' });
      assert.equal(cut.cutSheets[0].groups[0].id, 'agent-footer');
      await control({ type: 'workspace.set', posture: 'cut' });
      assert.equal((await state()).workspace.posture, 'cut');
      await control({ type: 'workspace.set', posture: 'pages', view: 'edit' });
      const current = await snapshot();
      const recorded = await call('huandeng_project_action', {
        action: 'checkpoints.create',
        requestId: randomUUID(),
        deckId: current.deckId,
        epoch: current.epoch,
        label: 'Agent parity checkpoint',
        actor: 'parity',
        expected: {
          manifest: current.manifestRevision,
          metadata: current.metadataRevision,
          pages: Object.fromEntries(
            current.pages.map((item) => [item.pageId, item.renderRevision]),
          ),
        },
      });
      assert.deepEqual(recorded.failed, []);
      namedVersion = recorded.saved.find((item) => item.pageId === originalPage).versionId;
    },
  );
  await check(
    'Paint opens the actual engine and accepts revision-bound layer, brush and filter commands',
    async () => {
      await control({ type: 'selection.set', pageId: originalPage, elementIds: [] });
      paintState = (await control({ type: 'paint.open', pageId: originalPage })).result;
      assert.ok(paintState.paintRevision);
      const advertised = await call('huandeng_capabilities', { domain: 'paint' });
      assert.deepEqual(paintState.commandSchemas, advertised.operations);
      assert.equal(Object.keys(paintState.commandSchemas).length, 37);
      await paint({ op: 'layer.add', name: 'Agent brushwork' });
      const layerId = paintState.activeLayerId;
      await paint({
        op: 'stroke',
        layerId,
        brush: 'penBrush',
        color: { r: 0, g: 90, b: 190 },
        size: 16,
        opacity: 1,
        points: [
          [60, 60, 0.5],
          [200, 150, 1],
          [320, 100, 0.5],
        ],
      });
      await paint({ op: 'filter', layerId, filter: 'invert', input: null });
      assert.equal(paintState.dirty, true);
      assert.equal(paintState.layers.at(-1).name, 'Agent brushwork');
      await screenshot('agent-paint');
    },
  );
  await check(
    'Paint exports exact PNG/PSD, vetoes dirty close, saves through writer and supports document Undo',
    async () => {
      const revisionBeforeRejection = paintState.paintRevision;
      const layersBeforeRejection = structuredClone(paintState.layers);
      const stale = await control(
        { type: 'paint', command: { op: 'layer.add', expectedPaintRevision: 'stale' } },
        { allowFailure: true },
      );
      assert.equal(stale.status, 'failed');
      assert.equal(stale.error.code, 'REVISION_CONFLICT');
      const dirtyClose = await control(
        {
          type: 'paint',
          command: { op: 'close', expectedPaintRevision: paintState.paintRevision },
        },
        { allowFailure: true },
      );
      assert.equal(dirtyClose.status, 'failed');
      assert.equal(dirtyClose.error.code, 'UNSAVED_CHANGES');
      await paint({ op: 'state' });
      assert.equal(paintState.paintRevision, revisionBeforeRejection);
      assert.deepEqual(paintState.layers, layersBeforeRejection);
      const png = await paint({ op: 'export', format: 'png' });
      const psd = await paint({ op: 'export', format: 'psd' });
      const pngBytes = Buffer.from(png.base64, 'base64'),
        psdBytes = Buffer.from(psd.base64, 'base64');
      assert.equal(pngBytes.subarray(1, 4).toString(), 'PNG');
      assert.equal(psdBytes.subarray(0, 4).toString(), '8BPS');
      await fs.writeFile(path.join(evidence, 'agent-paint.png'), pngBytes);
      await fs.writeFile(path.join(evidence, 'agent-paint.psd'), psdBytes);
      report.paintArtifacts = {
        pngSha256: createHash('sha256').update(pngBytes).digest('hex'),
        psdSha256: createHash('sha256').update(psdBytes).digest('hex'),
        pngBytes: pngBytes.length,
        psdBytes: psdBytes.length,
      };
      const savedPixels = await pngFingerprint(png.base64);
      const layerProperties = (layers) => layers.map(({ id: _id, ...properties }) => properties);
      const savedLayers = layerProperties(paintState.layers);
      const before = (await snapshot()).pages.find((item) => item.pageId === originalPage).data
        .elements.length;
      await paint({ op: 'save' });
      assert.equal(paintState.dirty, false);
      const savedTarget = paintState.savedTarget;
      assert.ok(savedTarget.elementId);
      assert.ok(savedTarget.operationId);
      const savedPage = (await snapshot()).pages.find((item) => item.pageId === originalPage);
      assert.equal(savedTarget.pageRevision, savedPage.pageRevision);
      assert.equal(paintState.pageRevision, savedPage.pageRevision);
      const savedElement = savedPage.data.elements.find(
        (item) => item.elementId === savedTarget.elementId,
      );
      assert.equal(savedElement.sourceArtifact.kind, 'raster-paint');
      assert.equal(savedElement.sourceArtifact.format, 'psd');
      assert.equal(
        savedElement.sourceArtifact.revision,
        'sha256:' + report.paintArtifacts.psdSha256,
      );
      assert.equal(
        savedElement.sourceArtifact.pngRevision,
        'sha256:' + report.paintArtifacts.pngSha256,
      );
      const projectRoot = path.dirname(entry);
      for (const [relative, digest] of [
        [savedElement.src, report.paintArtifacts.pngSha256],
        [savedElement.sourceArtifact.path, report.paintArtifacts.psdSha256],
      ]) {
        const file = path.resolve(projectRoot, relative);
        assert.ok(file.startsWith(projectRoot + path.sep));
        assert.equal(
          createHash('sha256')
            .update(await fs.readFile(file))
            .digest('hex'),
          digest,
        );
      }
      await paint({ op: 'close' });
      await control({ type: 'document.save' });
      assert.equal((await snapshot()).pages[0].data.elements.length, before + 1);
      await control({ type: 'document.history', direction: 'undo' });
      const undone = (await snapshot()).pages.find((item) => item.pageId === originalPage);
      assert.equal(undone.data.elements.length, before);
      assert.equal(
        undone.data.elements.some((item) => item.elementId === savedTarget.elementId),
        false,
      );
      await control({ type: 'document.history', direction: 'redo' });
      const redone = (await snapshot()).pages.find((item) => item.pageId === originalPage);
      assert.equal(redone.data.elements.length, before + 1);
      assert.deepEqual(
        redone.data.elements.find((item) => item.elementId === savedTarget.elementId),
        savedElement,
      );
      paintState = (
        await control({
          type: 'paint.open',
          pageId: originalPage,
          elementId: savedTarget.elementId,
        })
      ).result;
      assert.deepEqual(layerProperties(paintState.layers), savedLayers);
      assert.deepEqual(
        await pngFingerprint((await paint({ op: 'export', format: 'png' })).base64),
        savedPixels,
      );
      await paint({ op: 'close' });
    },
  );
  await check(
    'live presentation controls change actual presenter state and stop cleanly',
    async () => {
      await control({ type: 'presentation', action: 'start', fromCurrent: true });
      await page.locator('[data-hd-presenter]').waitFor({ state: 'visible' });
      await control({ type: 'presentation', action: 'blackout', enabled: true });
      await page.locator('[data-hd-presenter-blackout]').waitFor({ state: 'visible' });
      await control({ type: 'presentation', action: 'blackout', enabled: false });
      await control({ type: 'presentation', action: 'notes', enabled: true });
      await page.locator('[data-hd-presenter-notes]').waitFor({ state: 'visible' });
      await control({ type: 'presentation', action: 'stop' });
      assert.equal((await state()).presentation.active, false);
    },
  );
  await check(
    'native video preview and presentation control acknowledge actual media state',
    async () => {
      const asset = await call('huandeng_video_import', {
        deckId: context.deckId,
        name: 'parity.mp4',
        base64: (
          await fs.readFile(path.join(root, 'packages/core/src/pptd/fixtures/video-test.mp4'))
        ).toString('base64'),
        poster: {
          name: 'parity-poster.png',
          base64:
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9n8AAAAASUVORK5CYII=',
        },
      });
      await apply([
        {
          op: 'element.add',
          pageId: originalPage,
          element: {
            elementId: 'agent-video',
            elementType: 'video',
            src: asset.path,
            poster: { src: asset.poster.path },
            bounds: [100, 100, 320, 180],
            fit: { mode: 'contain' },
            playback: { muted: true, loop: false },
          },
        },
      ]);
      const videoRevision = (await snapshot()).pages.find(
        (item) => item.pageId === originalPage,
      ).pageRevision;
      await until(
        state,
        (value) => value.pageId === originalPage && value.pageRevision === videoRevision,
        'Renderer did not observe the saved video revision',
      );
      await control(
        { type: 'selection.set', pageId: originalPage, elementIds: ['agent-video'] },
        { expected: { pageId: originalPage, pageRevision: videoRevision } },
      );
      await control({
        type: 'workspace.set',
        view: 'edit',
        inspector: 'properties',
        inspectorCollapsed: false,
      });
      const video = async (scope, action, fields = {}) =>
        (
          await control({
            type: 'video',
            pageId: originalPage,
            elementId: 'agent-video',
            scope,
            action,
            ...fields,
          })
        ).result;
      assert.equal((await video('preview', 'open')).open, true);
      await until(
        () => video('preview', 'state'),
        (value) => value.durationMs === 3000,
        'Video metadata did not load',
      );
      const sought = await video('preview', 'seek', { timeMs: 1000 });
      assert.ok(Math.abs(sought.timeMs - 1000) < 40);
      await video('preview', 'settings', { volume: 0.25, rate: 1.5, muted: true });
      assert.equal((await video('preview', 'play')).playing, true);
      assert.equal((await video('preview', 'pause')).playing, false);
      const actual = await page.locator('video').evaluateAll((elements) =>
        elements.map((element) => ({
          paused: element.paused,
          volume: element.volume,
          rate: element.playbackRate,
          timeMs: element.currentTime * 1000,
        })),
      );
      assert.ok(
        actual.some(
          (item) => item.paused && item.volume === 0.25 && item.rate === 1.5 && item.timeMs >= 990,
        ),
      );
      assert.equal((await video('preview', 'close')).open, false);
      await control({ type: 'presentation', action: 'start', fromCurrent: true });
      await until(
        () => video('presentation', 'state'),
        (value) => value.durationMs === 3000,
        'Presentation video did not register',
      );
      await video('presentation', 'seek', { timeMs: 750 });
      assert.equal((await video('presentation', 'pause')).playing, false);
      await control({ type: 'presentation', action: 'stop' });
    },
  );
  await check(
    'public CLI and MCP export the saved page with Cut and version preconditions',
    async () => {
      const exported = await cli('--entry', entry, 'render', originalPage, '--include-cut');
      assert.ok(exported.url);
      const source = await snapshot();
      const model = source.metadata.project ?? {
        schemaVersion: 1,
        mainStory: { purpose: '', audience: '', takeaway: '' },
        sections: [],
        presentations: [],
      };
      await apply([
        {
          op: 'project.replace',
          project: {
            ...model,
            presentations: [
              ...model.presentations,
              {
                id: 'agent-pin-talk',
                title: 'Pinned acceptance',
                story: { purpose: '', audience: '', takeaway: '' },
                items: [
                  { id: 'saved', kind: 'page', pageId: originalPage, versionId: namedVersion },
                  { id: 'live', kind: 'page', pageId: originalPage },
                ],
              },
            ],
          },
        },
      ]);
      const talk = await call('huandeng_presentation_read', { presentationId: 'agent-pin-talk' });
      const pinned = talk.pages.find((item) => item.versionId === namedVersion);
      assert.ok(pinned?.occurrenceId);
      const exact = await cli(
        '--entry',
        entry,
        'render',
        originalPage,
        '--presentation',
        'agent-pin-talk',
        '--occurrence',
        pinned.occurrenceId,
        '--expected-version',
        namedVersion,
      );
      assert.ok(exact.url);
      const invalid = await agent.callTool({
        name: 'huandeng_render',
        arguments: {
          pageId: originalPage,
          presentationId: 'agent-pin-talk',
          occurrenceId: pinned.occurrenceId,
          expectedVersionId: null,
        },
      });
      assert.equal(invalid.isError, true);
      assert.equal(
        JSON.parse(invalid.content.find((item) => item.type === 'text').text).code,
        'REVISION_CONFLICT',
      );
      const viaCli = await cli('--entry', entry, 'capabilities', '--domain', 'editor');
      assert.ok(viaCli.commands.some((item) => item.type === 'paint'));
      const current = await snapshot();
      assert.equal(current.pages[0].pageId, originalPage);
    },
  );
  await check('public Desktop commands restore an actually minimized native window', async () => {
    const windowId = await application.evaluate(({ BrowserWindow }) => {
      const hosts = BrowserWindow.getAllWindows().filter((candidate) =>
        candidate.webContents.getURL().endsWith('/workspace-shell.html'),
      );
      if (hosts.length !== 1) throw new Error('Expected one acceptance host window.');
      return hosts[0].id;
    });
    const nativeState = () =>
      application.evaluate(({ BrowserWindow }, id) => {
        const host = BrowserWindow.fromId(id);
        if (!host || host.isDestroyed()) throw new Error('Acceptance host closed.');
        return {
          visible: host.isVisible(),
          minimized: host.isMinimized(),
          contentSize: host.getContentSize(),
        };
      }, windowId);
    await control({ type: 'desktop', action: 'minimize' });
    const minimized = await until(
      nativeState,
      (value) => value.minimized,
      'The public minimize command did not minimize its native window',
    );
    assert.equal((await state()).desktop.window.minimized, true);
    const restoredReceipt = await control({ type: 'desktop', action: 'restore' });
    const restored = await until(
      nativeState,
      (value) => value.visible && !value.minimized && value.contentSize.every((size) => size > 0),
      'The public restore command did not restore a usable native window',
    );
    assert.equal(restoredReceipt.result.visible, true);
    assert.equal(restoredReceipt.result.minimized, false);
    assert.ok(restoredReceipt.result.contentSize.every((size) => size > 0));
    const observed = (await state()).desktop.window;
    assert.equal(observed.visible, restored.visible);
    assert.equal(observed.minimized, restored.minimized);
    assert.deepEqual(observed.contentSize, restored.contentSize);
    await page.waitForFunction(() => innerWidth > 0 && innerHeight > 0);
    await page.locator('[data-hd-editor-canvas]').waitFor({ state: 'visible' });
    report.nativeWindowTransitions = { minimized, restored };
  });
  await check(
    'native bounds, guide creation and tab switching use the existing Desktop handlers',
    async () => {
      const original = await state();
      await control({ type: 'desktop', action: 'bounds', bounds: { width: 1200, height: 800 } });
      const resized = await state();
      assert.ok(resized.desktop.window.bounds.width >= 1040);
      const secondDirectory = path.join(evidence, 'Second Project');
      await fs.mkdir(secondDirectory);
      await control({
        type: 'desktop',
        action: 'create',
        directory: secondDirectory,
        title: 'Agent-created second project',
        template: 'guide',
      });
      const after = await state();
      assert.equal(after.desktop.projects.length, 2);
      const first = after.desktop.projects.find((item) => item.entryPath === entry);
      const second = after.desktop.projects.find((item) => item.entryPath !== entry);
      assert.ok(first && second);
      await until(
        () => cli('--entry', second.entryPath, 'editor', 'clients'),
        (value) =>
          value.clients.some(
            ({ state }) =>
              state.ready &&
              !state.loading &&
              !state.busy &&
              !state.dirty &&
              !state.closing &&
              Object.values(state.blockers ?? {}).every((blocked) => !blocked),
          ),
        'The newly created Editor did not become ready',
      );
      assert.equal((await cli('--entry', second.entryPath, 'inspect')).pages.length, 3);
      const guide = await until(
        async () => {
          for (const candidate of application.context().pages()) {
            if (!candidate.url().includes('/huandeng')) continue;
            const target = await candidate.evaluate(() => window.huandengDesktop.getContext());
            if (target.entryPath === second.entryPath) return candidate;
          }
        },
        Boolean,
        'The new guide renderer did not appear',
      );
      await guide.locator('[data-hd-editor-canvas]').waitFor({ state: 'visible' });
      await control({ type: 'desktop', action: 'activate-project', projectId: first.id });
      const active = await state();
      assert.equal(active.desktop.activeId, first.id);
      await control({ type: 'desktop', action: 'close-project', projectId: second.id });
      await until(
        state,
        (value) => value.desktop.projects.length === 1,
        'Second project did not close',
      );
      assert.equal(original.deckId, (await state()).deckId);
    },
  );
  await check('terminal window close records acceptance before renderer destruction', async () => {
    await control({ type: 'document.save' });
    const desktopProcess = application.process();
    const close = await control({ type: 'desktop', action: 'close-window' });
    assert.equal(close.result.accepted, true);
    assert.equal(close.result.completion, 'observe-project-discovery');
    const exitCode = await until(
      () => Promise.resolve(desktopProcess.exitCode),
      (value) => value !== null,
      'Desktop did not exit after guarded close',
      30000,
    );
    assert.equal(exitCode, 0, 'Desktop must exit successfully after guarded close');
  });
  assert.deepEqual(errors, [], 'Unexpected page errors');
  report.passed = true;
} catch (error) {
  report.error = String(error?.stack ?? error);
  report.failureDiagnostics = await captureAcceptanceFailure(application);
  report.openPages = application
    ?.context()
    .pages()
    .map((candidate) => candidate.url().split('?')[0]);
  try {
    if (page && !page.isClosed()) await screenshot('failure');
  } catch {}
  process.exitCode = 1;
} finally {
  await agent?.close().catch(() => {});
  await application?.close().catch(() => {});
  await fs.writeFile(path.join(evidence, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  process.stdout.write(
    JSON.stringify(
      { evidence, passed: report.passed, checks: checks.length, error: report.error },
      null,
      2,
    ) + '\n',
  );
}
