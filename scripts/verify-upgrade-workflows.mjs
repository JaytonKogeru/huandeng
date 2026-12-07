import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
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
const execute = promisify(execFile);
const executable = path.resolve(process.argv[2] ?? '');
const sourceProbe = process.argv.includes('--source');
const build = sourceProbe
  ? {
      productVersion: 'source development',
      sourceRevision: (await execute('git', ['rev-parse', 'HEAD'], { cwd: root })).stdout.trim(),
    }
  : JSON.parse(
      await fs.readFile(path.join(path.dirname(executable), 'huandeng-build.json'), 'utf8'),
    );
const cliFile = sourceProbe
  ? path.join(root, 'packages/core/huandeng.js')
  : path.join(path.dirname(executable), 'resources/app/node_modules/@open-slide/core/huandeng.js');
const evidence = path.join(root, '.verification', `upgrade-workflows-${randomUUID()}`);
const profile = path.join(evidence, 'profile');
const projects = path.join(evidence, '中文 Projects');
await fs.mkdir(profile, { recursive: true });
await fs.mkdir(projects, { recursive: true });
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
delete environment.HUANDENG_URL;
delete environment.HUANDENG_DEV_SERVER;
const checks = [];
const errors = [];
let application;
let home;
let shell;
let editor;
let entry;
const report = {
  passed: false,
  productVersion: build.productVersion,
  sourceRevision: build.sourceRevision,
  sourceProbe,
  checks,
  errors,
};
async function until(read, message, timeout = 45000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try {
      const result = await read();
      if (result) return result;
    } catch (error) {
      last = error;
    }
    await delay(100);
  }
  throw last ?? new Error(message);
}
async function view(suffix) {
  return until(
    () =>
      application
        .context()
        .pages()
        .find((page) => page.url().endsWith(suffix)),
    `Missing window ${suffix}`,
  );
}
async function projectView(target) {
  return until(async () => {
    for (const page of application.context().pages()) {
      if (!page.url().includes('/huandeng')) continue;
      const context = await page
        .evaluate(() => window.huandengDesktop.getContext())
        .catch(() => null);
      if (context?.entryPath === target) return page;
    }
  }, `Missing project ${target}`);
}
async function cli(...args) {
  const { stdout } = await execute(executable, [cliFile, '--entry', entry, ...args], {
    cwd: evidence,
    env: { ...environment, ELECTRON_RUN_AS_NODE: '1' },
    timeout: 60000,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}
async function requestFile(operations) {
  const snapshot = await cli('inspect');
  const request = {
    requestId: randomUUID(),
    actor: 'upgrade-acceptance-agent',
    deckId: snapshot.deckId,
    expected: {
      pages: Object.fromEntries(snapshot.pages.map((page) => [page.pageId, page.pageRevision])),
      manifest: snapshot.manifestRevision,
      metadata: snapshot.metadataRevision,
    },
    operations,
  };
  const file = path.join(evidence, `${request.requestId}.json`);
  await fs.writeFile(file, JSON.stringify(request));
  return file;
}
async function apply(operations) {
  const file = await requestFile(operations);
  const preview = await cli('preview', file);
  return cli('apply', file, '--preview-hash', preview.previewHash);
}
async function screenshot(name, page = editor) {
  await page.screenshot({ path: path.join(evidence, `${name}.png`), timeout: 15000 });
}
async function check(name, action) {
  await action();
  checks.push(name);
  process.stdout.write(`PASS ${name}\n`);
}
async function start() {
  application = await electron.launch({
    executablePath: executable,
    args: sourceProbe ? [path.join(root, 'packages/desktop')] : [],
    cwd: evidence,
    env: environment,
    timeout: 45000,
  });
  application.context().setDefaultTimeout(15000);
  application
    .context()
    .on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
  shell = await view('/workspace-shell.html');
  home = await view('/welcome.html');
  await application.evaluate(({ app, BrowserWindow }, directory) => {
    app.setPath('documents', directory);
    app.addRecentDocument = () => {
      throw new Error('An isolated Editor must not write to the operating system Recents.');
    };
    BrowserWindow.getAllWindows()[0].setContentSize(1520, 960);
  }, projects);
  await shell.locator('#workspace-home').click();
}
async function clickAndClose(page, selector) {
  await page
    .locator(selector)
    .click()
    .catch((error) => {
      // Electron can destroy a modal before Playwright receives the click acknowledgement.
      if (!page.isClosed()) throw error;
    });
  await until(() => page.isClosed(), 'The modal did not close after its action.');
  assert.equal(shell.isClosed(), false, 'Closing a modal must leave its parent alive.');
}

async function newProject(name, template, cancel = false) {
  await shell.locator('#workspace-home').click();
  await home.locator('#new-project').click();
  const dialog = await view('/new-project.html');
  await dialog.locator('#project-name').fill(name);
  if (template) await dialog.locator(`input[name="template"][value="${template}"]`).check();
  const expected = path.join(projects, name, 'deck.pptd');
  await until(
    async () => (await dialog.locator('#destination').innerText()) === expected,
    'The final project location is not shown.',
  );
  await screenshot(cancel ? 'new-project-cancel' : `new-project-${template}`, dialog);
  await clickAndClose(dialog, cancel ? '#cancel' : '#create');
  if (cancel) {
    assert.equal(
      await fs.stat(path.dirname(expected)).then(
        () => true,
        () => false,
      ),
      false,
    );
    return;
  }
  const page = await projectView(expected);
  await page.locator('[data-hd-editor-canvas]').waitFor({ state: 'visible' });
  return { entry: expected, page };
}
async function activate(page) {
  const context = await page.evaluate(() => window.huandengDesktop.getContext());
  const workspace = await shell.evaluate(() => window.huandengDesktop.getWorkspace());
  const project = workspace.projects.find((item) => item.entryPath === context.entryPath);
  await shell.locator(`[data-project-id="${project.id}"]`).click();
}
async function openPageTools(page, view) {
  await page.locator('[data-hd-page-tools]').click();
  await page.locator(`[data-hd-workspace-view="${view}"]`).click();
}
async function revealDock(page, dock, control) {
  const target = page.locator(control);
  const reveal = page.locator(`[data-hd-show-dock="${dock}"]`);
  await until(async () => {
    if (await target.isVisible()) return true;
    if (!(await reveal.isVisible())) return false;
    await reveal.click();
    return true;
  }, `The ${dock} dock did not provide its requested control.`);
  await target.waitFor({ state: 'visible' });
}
async function selectInspector(page, tab) {
  const control = `[data-hd-inspector-tab="${tab}"]`;
  await revealDock(page, 'inspector', control);
  await page.locator(control).click();
}
async function selectThumbnail(page, id) {
  const control = `[data-hd-thumbnail="${id}"]`;
  await revealDock(page, 'navigation', control);
  await page.locator(control).click();
}
const notesEditor = (page) => page.locator('[data-hd-notes-editor]');
async function showNotes(page) {
  if (!(await notesEditor(page).isVisible())) await selectInspector(page, 'story');
  await notesEditor(page).waitFor({ state: 'visible' });
}

async function conflict(local, remote, remoteTitle) {
  await showNotes(editor);
  let release;
  let caught;
  const incoming = new Promise((resolve) => {
    caught = resolve;
  });
  const held = new Promise((resolve) => {
    release = resolve;
  });
  let first = true;
  const handler = async (route) => {
    if (first) {
      first = false;
      caught();
      await held;
    }
    await route.continue();
  };
  await editor.route('**/__pptd/transactions', handler);
  try {
    await editor.locator('[data-hd-notes-editor]').fill(local);
    await Promise.race([
      incoming,
      delay(15000).then(() => {
        throw new Error('The local draft did not reach the shared writer.');
      }),
    ]);
    const snapshot = await cli('inspect');
    const slide = snapshot.pages[0];
    await apply([
      { op: 'page.notes.set', pageId: slide.pageId, text: remote },
      ...(remoteTitle
        ? [
            {
              op: 'element.patch',
              pageId: slide.pageId,
              elementId: slide.data.elements.find((element) => element.elementType === 'text')
                .elementId,
              set: { 'content.text': remoteTitle },
            },
          ]
        : []),
    ]);
    release();
    await editor.getByRole('button', { name: 'Review differences', exact: true }).click();
    await editor.locator('[data-hd-conflict-review]').waitFor();
  } finally {
    release();
    await editor.unroute('**/__pptd/transactions', handler);
  }
}
async function verifyHomeEntry() {
  await home.locator('body[data-locale-ready="true"]').waitFor({ state: 'visible' });
  const heading = home.getByRole('heading', { level: 1 });
  const primary = home.locator('.actions button.primary');
  assert.equal(await heading.innerText(), 'Start a project');
  assert.equal(await primary.getAttribute('id'), 'new-project');
  assert.equal(await home.locator('.actions button').first().getAttribute('id'), 'new-project');
  assert.equal(await home.locator('#recent-last-opened').isVisible(), false);
  await screenshot('home-first-use', home);
  await home.locator('#ui-locale').selectOption('zh-CN');
  await until(
    async () => (await heading.innerText()) === '开始一个项目',
    'Home did not translate the first-project guidance.',
  );
  await screenshot('home-first-use-zh', home);
  await home.locator('#ui-locale').selectOption('en');
  await until(
    async () => (await heading.innerText()) === 'Start a project',
    'Home did not restore English.',
  );
}

async function verifyReturningHome() {
  await shell.locator('#workspace-home').click();
  await home
    .locator('#recent-projects .project:not(:disabled)')
    .first()
    .waitFor({ state: 'visible' });
  assert.equal(await home.getByRole('heading', { level: 1 }).innerText(), 'Continue a project');
  assert.equal(await home.locator('.actions button.primary').getAttribute('id'), 'open-project');
  assert.equal(await home.locator('#recent-last-opened').isVisible(), true);
  await screenshot('home-returning', home);
  await home.locator('#recent-projects .project:not(:disabled)').first().click();
  await editor.locator('[data-hd-editor-canvas]').waitFor({ state: 'visible' });
}

async function setViewport(width, height) {
  await application.evaluate(
    ({ BrowserWindow }, [width, height]) => {
      BrowserWindow.getAllWindows()[0].setContentSize(width, height);
    },
    [width, height],
  );
  await until(
    async () => (await editor.evaluate(() => innerWidth)) === width,
    `The native content width did not reach ${width} pixels.`,
  );
}

async function verifyModalEditing() {
  await activate(editor);
  const before = (await cli('inspect')).pages.map((page) => page.pageRevision);
  await application.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu()
      .items.flatMap((menu) => menu.submenu?.items ?? [])
      .find((item) => item.accelerator === 'CmdOrCtrl+N');
    item.click();
  });
  const modal = await view('/new-project.html');
  try {
    const name = modal.locator('#project-name');
    await name.fill('Modal baseline');
    await name.press('End');
    await name.press('x');
    assert.equal(await name.inputValue(), 'Modal baselinex');
    await application.evaluate(({ Menu }) => {
      const item = Menu.getApplicationMenu()
        .items.flatMap((menu) => menu.submenu?.items ?? [])
        .find((item) => item.accelerator === 'CmdOrCtrl+Z');
      item.click();
    });
    await until(
      async () => (await name.inputValue()) === 'Modal baseline',
      'Undo did not reach the focused modal input.',
    );
    await application.evaluate(({ Menu }) => {
      const item = Menu.getApplicationMenu()
        .items.flatMap((menu) => menu.submenu?.items ?? [])
        .find((item) => item.accelerator === 'CmdOrCtrl+A');
      item.click();
    });
    assert.equal(
      await name.evaluate((input) => input.selectionEnd - input.selectionStart),
      'Modal baseline'.length,
    );
    assert.deepEqual(
      (await cli('inspect')).pages.map((page) => page.pageRevision),
      before,
    );
    await screenshot('modal-native-edit-target', modal);
  } finally {
    await clickAndClose(modal, '#cancel');
  }
}

async function verifyCloseVeto(other) {
  await activate(editor);
  await showNotes(editor);
  const initial = await notesEditor(editor).inputValue();
  await activate(other);
  await other.evaluate(() => {
    window.__closeProbe = {};
    window.__closeProbe.unsubscribe = window.huandengDesktop.onBeforeLeave(async () => {
      window.__closeProbe.entered = true;
      await new Promise((resolve) => {
        window.__closeProbe.release = resolve;
      });
      throw new Error('Injected acceptance veto');
    });
  });
  await application.evaluate(({ dialog, BrowserWindow }) => {
    global.__closeProbeDialog = dialog.showMessageBox;
    dialog.showMessageBox = async () => ({ response: 0 });
    BrowserWindow.getAllWindows()
      .find((view) => view.webContents.getURL().endsWith('/workspace-shell.html'))
      .close();
  });
  try {
    await until(
      () => other.evaluate(() => window.__closeProbe.entered),
      'The delayed close handler was not reached.',
    );
    assert.equal(await editor.evaluate(() => document.documentElement.inert), true);
    assert.equal(await other.evaluate(() => document.documentElement.inert), true);
    await editor.keyboard.type('must not enter the acknowledged project');
    assert.equal(await notesEditor(editor).inputValue(), initial);
    const state = await shell.evaluate(() => window.huandengDesktop.getWorkspace());
    assert.equal(
      await shell.evaluate(async (id) => {
        try {
          await window.huandengDesktop.activateProject(id);
          return false;
        } catch {
          return true;
        }
      }, state.projects[0].id),
      true,
    );
    await other.evaluate(() => window.__closeProbe.release());
    await until(
      () => editor.evaluate(() => !document.documentElement.inert),
      'A close veto did not resume every project.',
    );
    assert.equal(await other.evaluate(() => document.documentElement.inert), false);
    await activate(editor);
    await screenshot('close-veto-resumed', editor);
  } finally {
    await other
      .evaluate(() => {
        window.__closeProbe.release?.();
        window.__closeProbe.unsubscribe();
        delete window.__closeProbe;
      })
      .catch(() => {});
    await application.evaluate(({ dialog }) => {
      dialog.showMessageBox = global.__closeProbeDialog;
      delete global.__closeProbeDialog;
    });
  }
}

async function writerRequest(page, route, body) {
  const context = await page.evaluate(() => window.huandengDesktop.getContext());
  const directory = path.join(environment.HUANDENG_RUNTIME_DIR, 'sessions');
  let discovery;
  for (const file of await fs.readdir(directory)) {
    if (!file.endsWith('.json')) continue;
    const record = JSON.parse(await fs.readFile(path.join(directory, file), 'utf8'));
    if (record.url === context.serviceUrl) {
      discovery = record;
      break;
    }
  }
  assert.ok(discovery, 'The native writer must remain discoverable.');
  const response = await fetch(context.serviceUrl + '/__pptd' + route, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-huandeng-token': discovery.agentToken },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, body: await response.json() };
}

async function verifyNativeInkClose(blank) {
  await activate(blank.page);
  const snapshot = (await writerRequest(blank.page, '/session')).body;
  const page = snapshot.pages[0];
  const started = await writerRequest(blank.page, '/live-drawing', {
    action: 'start',
    pageId: page.pageId,
    pageRevision: page.pageRevision,
  });
  assert.equal(started.status, 200);
  const sessionId = started.body.sessionId;
  const stroke = {
    color: '#147a7c',
    width: 0.003,
    points: [
      [0.2, 0.2],
      [0.6, 0.5],
    ],
  };
  assert.equal(
    (await writerRequest(blank.page, '/live-drawing', { action: 'append', sessionId, stroke }))
      .status,
    200,
  );
  const changed = await writerRequest(blank.page, '/transactions', {
    requestId: randomUUID(),
    deckId: snapshot.deckId,
    actor: 'native-close-acceptance',
    expected: { pages: { [page.pageId]: page.pageRevision } },
    operations: [
      { op: 'page.notes.set', pageId: page.pageId, text: 'Saved while live ink was retained' },
    ],
  });
  assert.equal(changed.status, 200);
  assert.notEqual(
    (await writerRequest(blank.page, '/live-drawing', { action: 'finish', sessionId })).status,
    200,
  );
  await blank.page.locator('[data-hd-live-drawing-status]').waitFor({ state: 'visible' });
  const refusal = await blank.page.evaluate(async () => {
    try {
      await window.huandengDesktop.closeProject();
      return null;
    } catch (error) {
      return String(error.message ?? error);
    }
  });
  assert.match(refusal, /drawing|draft/i);
  assert.equal(blank.page.isClosed(), false);
  assert.equal((await writerRequest(blank.page, '/live-drawing')).body.strokes.length, 1);
  await application.evaluate(({ dialog, BrowserWindow }) => {
    global.__inkCloseOriginalDialog = dialog.showMessageBox;
    global.__inkCloseMessages = [];
    dialog.showMessageBox = async (_window, options) => {
      global.__inkCloseMessages.push(options.message);
      return { response: 0 };
    };
    BrowserWindow.getAllWindows()
      .find((view) => view.webContents.getURL().endsWith('/workspace-shell.html'))
      .close();
  });
  try {
    await until(
      () => application.evaluate(() => global.__inkCloseMessages.length > 0),
      'Retained live ink did not veto whole-window close.',
    );
    await until(
      () => blank.page.evaluate(() => !document.documentElement.inert),
      'Ink close veto did not resume input.',
    );
    assert.equal(shell.isClosed(), false);
    const retained = (await writerRequest(blank.page, '/live-drawing')).body;
    assert.equal(retained.sessionId, sessionId);
    assert.deepEqual(retained.strokes, [stroke]);
    assert.equal(retained.status, 'conflicted');
    await screenshot('live-ink-close-veto', blank.page);
  } finally {
    await application.evaluate(({ dialog }) => {
      dialog.showMessageBox = global.__inkCloseOriginalDialog;
      delete global.__inkCloseOriginalDialog;
      delete global.__inkCloseMessages;
    });
  }
  await blank.page.getByRole('button', { name: 'Discard drawing', exact: true }).click();
  await until(
    async () => (await writerRequest(blank.page, '/live-drawing')).body === null,
    'Explicit discard did not clear retained ink.',
  );
  await blank.page.locator('[data-hd-live-drawing-status]').waitFor({ state: 'hidden' });
  await blank.page
    .evaluate(() => window.huandengDesktop.closeProject())
    .catch((error) => {
      if (!blank.page.isClosed()) throw error;
    });
  await until(() => blank.page.isClosed(), 'A clean tab did not close after explicit ink discard.');
  await editor.evaluate((target) => window.huandengDesktop.openRecent(target), blank.entry);
  blank.page = await projectView(blank.entry);
  await blank.page.locator('[data-hd-editor-canvas]').waitFor({ state: 'visible' });
  assert.equal(
    (await writerRequest(blank.page, '/session')).body.pages[0].data.notes,
    'Saved while live ink was retained',
  );
  await activate(editor);
}

async function verifyFinalSealGeneration(other) {
  await activate(editor);
  await showNotes(editor);
  await activate(other);
  await other.evaluate(() => {
    window.__sealProbe = {};
    window.__sealProbe.unsubscribe = window.huandengDesktop.onBeforeLeave(async ({ phase }) => {
      if (phase !== 'seal') return;
      window.__sealProbe.entered = true;
      await new Promise((resolve) => {
        window.__sealProbe.release = resolve;
      });
    });
  });
  await application.evaluate(({ dialog, ipcMain, BrowserWindow }, targetUrl) => {
    global.__sealOriginalDialog = dialog.showMessageBox;
    global.__sealMessages = [];
    global.__sealAcknowledged = false;
    dialog.showMessageBox = async (_window, options) => {
      global.__sealMessages.push(options.message);
      return { response: 0 };
    };
    global.__sealListener = (event, result) => {
      if (result?.phase === 'seal' && result.ok && event.sender.getURL() === targetUrl)
        global.__sealAcknowledged = true;
    };
    ipcMain.on('huandeng:before-leave-result', global.__sealListener);
    BrowserWindow.getAllWindows()
      .find((view) => view.webContents.getURL().endsWith('/workspace-shell.html'))
      .close();
  }, editor.url());
  const lateNote = 'Late asynchronous note after its final close acknowledgement';
  try {
    await until(
      async () =>
        (await other.evaluate(() => window.__sealProbe.entered)) &&
        (await application.evaluate(() => global.__sealAcknowledged)),
      'Both final-seal states were not reached.',
    );
    await editor.evaluate((text) => {
      const field = document.querySelector('[data-hd-notes-editor]');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, text);
      // Model an already-running asynchronous producer by invoking the actual Notes
      // callback directly; frozen native input must remain blocked.
      const propsKey = Object.keys(field).find((key) => key.startsWith('__reactProps$'));
      const onChange = propsKey && field[propsKey]?.onChange;
      assertNeverMissing(onChange);
      onChange({ target: field });
      function assertNeverMissing(callback) {
        if (typeof callback !== 'function')
          throw new Error('The Notes callback is unavailable for the late-producer probe.');
      }
    }, lateNote);
    await other.evaluate(() => window.__sealProbe.release());
    await until(
      () => application.evaluate(() => global.__sealMessages.length > 0),
      'A stale final acknowledgement did not veto close.',
    );
    await until(
      () => editor.evaluate(() => !document.documentElement.inert),
      'Final-generation veto did not restore input.',
    );
    assert.equal(shell.isClosed(), false);
    await activate(editor);
    await until(
      async () => (await cli('inspect')).pages[0].data.notes === lateNote,
      'The late note did not survive the close veto.',
    );
    await screenshot('close-final-generation-veto');
  } finally {
    await other
      .evaluate(() => {
        window.__sealProbe.release?.();
        window.__sealProbe.unsubscribe();
        delete window.__sealProbe;
      })
      .catch(() => {});
    await application.evaluate(({ dialog, ipcMain }) => {
      dialog.showMessageBox = global.__sealOriginalDialog;
      ipcMain.removeListener('huandeng:before-leave-result', global.__sealListener);
      delete global.__sealOriginalDialog;
      delete global.__sealMessages;
      delete global.__sealAcknowledged;
      delete global.__sealListener;
    });
  }
}

async function verifyProjectCheckpoints() {
  const button = editor.getByRole('button', { name: 'Save Project checkpoint', exact: true });
  const result = editor.locator('[data-hd-checkpoint-result]');
  const expectResult = (text) =>
    until(async () => (await result.innerText()) === text && (await result.isVisible()), text);
  const [first, second, untouched] = (await cli('inspect')).pages;
  const initialNote = first.data.notes;
  await setViewport(1040, 680);
  await button.waitFor({ state: 'visible', timeout: 4500 });
  await button.click();
  await expectResult('Checkpoint: 3 saved, 0 unchanged (3 first checkpoints)');
  const initial = await cli('history', first.pageId);
  assert.equal(initial.length, 1);

  const siblingNote = 'A different saved page changed';
  assert.equal(
    (await apply([{ op: 'page.notes.set', pageId: second.pageId, text: siblingNote }])).ok,
    true,
  );
  await selectThumbnail(editor, second.pageId);
  await showNotes(editor);
  await until(
    async () => (await notesEditor(editor).inputValue()) === siblingNote,
    'The other page change did not arrive.',
  );
  await selectThumbnail(editor, first.pageId);
  await showNotes(editor);
  await until(
    async () => (await notesEditor(editor).inputValue()) === initialNote,
    'The first page did not open.',
  );

  const draft = 'Typed and checkpointed in the same click';
  const requests = [];
  const observe = (request) => {
    if (request.url().endsWith('/__pptd/transactions') && request.postData()?.includes(draft))
      requests.push('save draft');
    if (request.url().endsWith('/__pptd/checkpoints')) requests.push('record checkpoints');
  };
  editor.on('request', observe);
  try {
    // Start on a real canvas Notes field; do not give the autosave timer a head start.
    await editor.evaluate((text) => {
      const field = document.querySelector('[data-hd-notes-editor]');
      const checkpoint = document.querySelector('[data-hd-project-checkpoint]');
      field.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, text);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      if (checkpoint.disabled)
        throw new Error('Checkpoint is unavailable for an ordinary slide draft.');
      checkpoint.click();
    }, draft);
    await expectResult('Checkpoint: 2 saved, 1 unchanged');
    assert.deepEqual(requests, ['save draft', 'record checkpoints']);
    await selectInspector(editor, 'properties');
    if ((await editor.locator('html').getAttribute('data-hd-appearance')) === 'glass')
      await editor
        .locator('[data-hd-inspector] > [role="tablist"][data-hd-shared-selection="pill"]')
        .waitFor();
    const inspectorLayout = await editor
      .locator('[data-hd-inspector] > [role="tablist"]')
      .evaluate((list) => {
        const bounds = list.getBoundingClientRect();
        return {
          overflow: list.scrollWidth > list.clientWidth + 1,
          width: bounds.width,
          rowTops: Array.from(list.querySelectorAll('[role="tab"]')).map(
            (tab) => tab.getBoundingClientRect().top,
          ),
          labels: Array.from(list.querySelectorAll('[role="tab"]')).map((tab) => {
            const label = tab.querySelector('[data-hd-capsule-label]') ?? tab;
            const box = tab.getBoundingClientRect();
            const labelBox = label.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(label);
            const text = range.getBoundingClientRect();
            const style = getComputedStyle(tab);
            const labelStyle = getComputedStyle(label);
            const left =
              box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
            const right =
              box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
            const fits = text.left >= left - 1 && text.right <= right + 1;
            const ellipsized =
              label !== tab &&
              labelBox.left >= left - 1 &&
              labelBox.right <= right + 1 &&
              labelStyle.overflowX === 'hidden' &&
              labelStyle.textOverflow === 'ellipsis' &&
              labelStyle.whiteSpace === 'nowrap';
            return {
              text: tab.textContent.trim(),
              name: tab.getAttribute('aria-label') ?? tab.textContent.trim(),
              width: text.width,
              available: right - left,
              contained: fits || ellipsized,
              clipped: label.scrollWidth > label.clientWidth + 1,
              ellipsized,
            };
          }),
          tabs: Array.from(list.querySelectorAll('[role="tab"]')).map((tab) => {
            const rect = tab.getBoundingClientRect();
            return (
              rect.left >= bounds.left - 1 &&
              rect.right <= bounds.right + 1 &&
              rect.top >= bounds.top - 1 &&
              rect.bottom <= bounds.bottom + 1
            );
          }),
        };
      });
    assert.equal(inspectorLayout.overflow, false);
    assert.ok(inspectorLayout.width > 0, 'The Inspector tab row must actually be visible.');
    assert.deepEqual(inspectorLayout.tabs, [true, true, true, true, true]);
    assert.ok(
      inspectorLayout.labels.every((label) => label.contained),
      'Inspector text must fit inside its padded tab or use a contained ellipsis.',
    );
    assert.ok(
      inspectorLayout.labels.some((label) => label.clipped && label.ellipsized),
      'The minimum viewport must exercise a real truncated label.',
    );
    for (const label of inspectorLayout.labels) {
      assert.equal(
        label.name,
        label.text,
        'Truncation must preserve the full accessible tab name.',
      );
      assert.equal(await editor.getByRole('tab', { name: label.text, exact: true }).count(), 1);
    }
    assert.ok(
      inspectorLayout.rowTops.every((top) => Math.abs(top - inspectorLayout.rowTops[0]) < 1),
      'All five Inspector tabs must share one row.',
    );
    const checkpointLayout = await editor.evaluate(() => {
      const notice = document.querySelector('[data-hd-checkpoint-result]').getBoundingClientRect();
      const heading = document
        .querySelector('[data-hd-inspector]')
        .firstElementChild.getBoundingClientRect();
      return {
        top: notice.top,
        bottom: notice.bottom,
        headingBottom: heading.bottom,
        viewportHeight: innerHeight,
      };
    });
    assert.ok(
      checkpointLayout.top > checkpointLayout.headingBottom,
      'Checkpoint feedback must sit below the Inspector heading.',
    );
    assert.ok(
      checkpointLayout.bottom <= checkpointLayout.viewportHeight,
      'Checkpoint feedback must remain inside the window.',
    );
    report.compactInspector = inspectorLayout;
    report.checkpointLayout = checkpointLayout;
    await screenshot('checkpoint-real-draft-minimum');
  } finally {
    editor.off('request', observe);
  }

  const [history, sibling, stable] = await Promise.all(
    [first, second, untouched].map(({ pageId }) => cli('history', pageId)),
  );
  assert.deepEqual([history.length, sibling.length, stable.length], [2, 2, 1]);
  assert.equal((await cli('history', first.pageId, history[0].versionId)).page.data.notes, draft);
  assert.equal(
    (await cli('history', second.pageId, sibling[0].versionId)).page.data.notes,
    siblingNote,
  );

  await openPageTools(editor, 'history');
  const view = editor.locator('[data-hd-page-history]');
  await view.locator(`[data-hd-version="${history[0].versionId}"]`).waitFor({ state: 'visible' });
  await button.click();
  await expectResult('Checkpoint: 0 saved, 3 unchanged');
  assert.deepEqual(await cli('history', first.pageId), history);
  await screenshot('checkpoint-page-history-minimum');

  await view.locator(`[data-hd-version="${initial[0].versionId}"]`).click();
  await view.locator('[data-hd-restore-version]').click();
  await until(async () => {
    const current = await cli('inspect');
    return (
      current.pages[0].data.notes === initialNote && current.pages[1].data.notes === siblingNote
    );
  }, 'Restoring the first page did not preserve its sibling.');
  await openPageTools(editor, 'edit');
  await selectInspector(editor, 'properties');
  await setViewport(1520, 960);
}

async function verifyPaintDraftRetention() {
  const original = await cli('inspect');
  const added = await apply([{ op: 'page.add', page: { elements: [], notes: '' } }]);
  const pageId = added.createdPages[0].pageId;
  const projectResult = await cli('story-project');
  const current = projectResult.project ?? projectResult;
  const baseProject = {
    schemaVersion: 1,
    mainStory: current.mainStory,
    sections: current.sections,
    presentations: current.presentations,
  };
  const presentationId = 'private-paint-retention';
  await apply([
    {
      op: 'project.replace',
      project: {
        ...baseProject,
        presentations: [
          ...baseProject.presentations,
          {
            id: presentationId,
            title: 'Private Paint retention',
            story: { purpose: '', audience: '', takeaway: '' },
            items: [{ id: 'private-paint-occurrence', kind: 'page', pageId }],
          },
        ],
      },
    },
  ]);
  await setViewport(1520, 960);
  await application.evaluate(({ webContents }, directory) => {
    global.__paintDownloads = [];
    const sessions = new Set(webContents.getAllWebContents().map((contents) => contents.session));
    for (const session of sessions) {
      session.setDownloadPath(directory);
      session.on('will-download', (_event, item) => {
        const record = {
          name: item.getFilename(),
          path: directory + '/native-paint-' + (global.__paintDownloads.length + 1) + '.psd',
          state: 'started',
        };
        global.__paintDownloads.push(record);
        item.setSavePath(record.path);
        item.once('done', (_done, state) => {
          record.state = state;
        });
      });
    }
  }, evidence);
  const picker = editor.locator('.hd-collection-select');
  const paint = editor.locator('[data-hd-inline-paint]');
  const beginPainting = async () => {
    await editor.locator('[data-hd-start-paint]').click();
    const iframe = await paint.locator('iframe').elementHandle();
    const frame = await iframe.contentFrame();
    if (!frame) throw new Error('The native Paint frame did not open.');
    await frame.locator('canvas.hd-paint-slide-surface').first().waitFor({ timeout: 20000 });
    const canvases = await frame.locator('canvas.hd-paint-slide-surface').evaluateAll((items) =>
      items.map((item) => {
        const bounds = item.getBoundingClientRect();
        return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
      }),
    );
    const surface = canvases.find((item) => item.width >= 450 && item.height >= 250);
    const bounds = await paint.locator('iframe').boundingBox();
    if (!surface || !bounds) throw new Error('The native painting surface is not visible.');
    const point = (x, y) => [
      bounds.x + surface.x + x * surface.width,
      bounds.y + surface.y + y * surface.height,
    ];
    await editor.mouse.move(...point(0.35, 0.45));
    await editor.mouse.down();
    await editor.mouse.move(...point(0.48, 0.6), { steps: 8 });
    await editor.mouse.move(...point(0.61, 0.48), { steps: 8 });
    await editor.mouse.up();
    await until(
      async () => (await paint.getByRole('status').innerText()) === 'Unsaved painting changes',
      'The native brush stroke did not create a private draft.',
    );
    const token = randomUUID();
    await frame.evaluate((value) => {
      window.__paintRetentionProbe = value;
    }, token);
    return { frame, token };
  };
  const retainAndDownload = async ({ frame, token }, reason) => {
    assert.equal(frame.isDetached(), false, 'An external change unmounted the private painting.');
    assert.equal(await frame.evaluate(() => window.__paintRetentionProbe), token);
    assert.equal(await paint.getByRole('status').innerText(), 'Unsaved painting changes');
    const index = await application.evaluate(() => global.__paintDownloads.length);
    await paint.getByRole('button', { name: 'Download PSD draft', exact: true }).click();
    const download = await until(
      () =>
        application.evaluate((_electron, index) => {
          const record = global.__paintDownloads[index];
          if (!record || record.state === 'started') return null;
          return record;
        }, index),
      'Electron did not complete the current Paint PSD download.',
      20000,
    ).catch(async (error) => {
      report.paintDownloads = await application.evaluate(() => global.__paintDownloads);
      throw error;
    });
    assert.equal(download.state, 'completed');
    assert.equal(download.name, 'HUANDENG-painting-draft.psd');
    const draftPath = path.join(evidence, 'paint-private-after-' + reason + '.psd');
    await fs.copyFile(download.path, draftPath);
    const bytes = await fs.readFile(draftPath);
    assert.ok(bytes.length > 48);
    assert.equal(bytes.subarray(0, 4).toString(), '8BPS');
    assert.ok(bytes.readUInt32BE(18) > 0 && bytes.readUInt32BE(14) > 0);
    report.paintDrafts ??= [];
    report.paintDrafts.push({
      reason,
      file: path.basename(draftPath),
      bytes: bytes.length,
      width: bytes.readUInt32BE(18),
      height: bytes.readUInt32BE(14),
    });
    assert.equal(frame.isDetached(), false);
    assert.equal(await paint.getByRole('status').innerText(), 'Unsaved painting changes');
    await screenshot('paint-private-after-' + reason);
    await paint.getByRole('button', { name: 'Edit objects', exact: true }).click();
    await paint.getByRole('button', { name: 'Discard and return', exact: true }).click();
    await until(() => frame.isDetached(), 'Explicit discard did not close the Paint workspace.');
  };

  await until(
    async () => (await picker.locator('option[value="' + presentationId + '"]').count()) === 1,
    'The disposable Presentation did not arrive.',
  );
  await picker.selectOption(presentationId);
  const presentationDraft = await beginPainting();
  assert.equal((await apply([{ op: 'project.replace', project: baseProject }])).ok, true);
  await until(
    async () => (await picker.locator('option[value="' + presentationId + '"]').count()) === 0,
    'The removed Presentation did not disappear from the current project.',
  );
  await retainAndDownload(presentationDraft, 'presentation-removal');

  await picker.selectOption('');
  await selectThumbnail(editor, pageId);
  const pageDraft = await beginPainting();
  assert.equal((await apply([{ op: 'page.remove', pageId }])).ok, true);
  await until(
    async () => (await editor.locator('[data-hd-thumbnail="' + pageId + '"]').count()) === 0,
    'The removed Slide did not disappear from navigation.',
  );
  await retainAndDownload(pageDraft, 'page-removal');
  await picker.selectOption('');
  await selectThumbnail(editor, original.pages[0].pageId);
  await editor.locator('[data-hd-editor-canvas]').waitFor({ state: 'visible' });
}

async function verifyClassicOptics() {
  const settings = editor.getByRole('button', { name: 'Workspace settings' });
  const appearance = editor.getByRole('combobox', { name: 'Appearance', exact: true });
  const mode = () => editor.locator('html').getAttribute('data-hd-appearance');
  const maps = editor.locator('svg.atelier-optical-definitions feImage[href^="data:image/png"]');
  // Keep the optical test independent of the OS setting without changing it.
  const cdp = await application.context().newCDPSession(editor);
  await cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'no-preference' }],
  });
  try {
    await settings.click();
    assert.equal(await appearance.inputValue(), 'glass');
    await until(async () => (await maps.count()) > 0, 'Liquid Glass did not build rim maps.', 6000);
    await appearance.selectOption('classic');
    await until(async () => (await mode()) === 'classic', 'Classic was not applied.');
    await editor.keyboard.press('Escape');
    await setViewport(1240, 820);
    await until(
      async () => (await maps.count()) === 0,
      'Classic retained Liquid Glass rim maps.',
      5000,
    );
    await delay(200); // Exceed the Glass resize debounce.
    assert.equal(await maps.count(), 0);
    await screenshot('practice-editor-classic');
    await settings.click();
    await appearance.selectOption('glass');
    await until(async () => (await mode()) === 'glass', 'Liquid Glass was not restored.');
    await editor.keyboard.press('Escape');
    await until(async () => (await maps.count()) > 0, 'Glass rim maps did not return.', 6000);
    await screenshot('practice-editor-glass-restored');
    await setViewport(1520, 960);
  } finally {
    await cdp.detach();
  }
}

async function verifyWorkspaceKeyboard() {
  const activeRegion = () =>
    editor.evaluate(() => {
      const owner = document.activeElement?.closest(
        '[data-hd-focus-region], [data-hd-keyboard-region="timeline"]',
      );
      return owner?.dataset.hdFocusRegion ?? owner?.dataset.hdKeyboardRegion;
    });
  const activeControl = (selector) =>
    editor.evaluate((value) => !!document.activeElement?.matches(value), selector);
  const leaveAndReturn = async (region, control) => {
    assert.equal(await activeRegion(), region);
    await editor.keyboard.press('F6');
    const next = await activeRegion();
    assert.ok(next && next !== region, `F6 is stuck in ${region}`);
    await editor.keyboard.press('Shift+F6');
    assert.equal(await activeRegion(), region);
    if (control)
      assert.equal(
        await activeControl(control),
        true,
        `F6 did not focus a usable ${region} control`,
      );
  };
  await showNotes(editor);
  await notesEditor(editor).focus();
  await leaveAndReturn('notes', '[data-hd-notes-editor]');
  await selectInspector(editor, 'animation');
  const timeline = editor.locator('[data-hd-keyboard-region="timeline"]');
  await timeline.waitFor();
  await timeline.focus();
  await leaveAndReturn('timeline', 'button:not(:disabled), input:not(:disabled), [tabindex="0"]');

  const sourceName = 'keyboard-source.txt';
  const sourceText = 'Synthetic supporting document.\n';
  const source = path.join(path.dirname(entry), sourceName);
  await fs.writeFile(source, sourceText);
  await revealDock(editor, 'navigation', '[data-hd-resource-menu]');
  await editor.locator('[data-hd-resource-menu]').click();
  await editor.locator('[data-hd-editor-sidebar="files"]').click();
  await editor.locator(`[data-hd-project-file="${sourceName}"]`).click();
  const preview = editor.locator(`[data-hd-file-preview="${sourceName}"]`);
  await preview.focus();
  await leaveAndReturn('file-preview');
  await preview.focus();
  await editor.keyboard.press('F1');
  const help = editor.getByRole('dialog').filter({ hasText: /Keyboard shortcuts/i });
  await help.waitFor();
  await editor.keyboard.press('Escape');
  await help.waitFor({ state: 'hidden' });
  assert.equal(await activeRegion(), 'file-preview');
  const revisions = async () =>
    (await cli('inspect')).pages.map((page) => [page.pageId, page.pageRevision]);
  const before = await revisions();
  await editor.keyboard.press('Delete');
  await editor.keyboard.press('Control+z');
  assert.equal(await fs.readFile(source, 'utf8'), sourceText);
  assert.deepEqual(await revisions(), before);
  await editor.keyboard.press('Control+w');
  await preview.waitFor({ state: 'hidden' });

  for (const mode of ['browse', 'outline', 'sections', 'notes', 'history']) {
    await openPageTools(editor, mode);
    await editor.locator(`[data-hd-focus-region="${mode}"]:visible`).waitFor();
    await editor.locator(`[data-hd-focus-region="${mode}"]:visible`).focus();
    await leaveAndReturn(mode);
    assert.equal(
      await activeControl(
        'button:not(:disabled):not([aria-disabled="true"]), input, textarea, select, [tabindex="0"]',
      ),
      true,
      `F6 did not focus a usable ${mode} control`,
    );
  }
  await openPageTools(editor, 'edit');
  await selectInspector(editor, 'properties');
}

async function verifyOccurrenceNotes() {
  const snapshot = await cli('inspect');
  const slide = snapshot.pages[0];
  const source = path.join(path.dirname(entry), slide.path);
  const originalBytes = await fs.readFile(source);
  const versionInput = path.join(evidence, 'occurrence-notes-version.json');
  await fs.writeFile(
    versionInput,
    JSON.stringify({
      requestId: randomUUID(),
      label: 'For distinct occurrence notes',
      expectedPageRevision: slide.pageRevision,
      expectedMetadataRevision: snapshot.metadataRevision,
      actor: 'human',
    }),
  );
  const version = await cli('record-version', slide.pageId, versionInput);
  const story = { purpose: '', audience: '', takeaway: '' };
  const project = await cli('story-project');
  const projectModel = project.project ?? project;
  const id = 'occurrence-notes-check';
  const receipt = await apply([
    {
      op: 'project.replace',
      project: {
        schemaVersion: 1,
        mainStory: projectModel.mainStory ?? story,
        sections: [
          {
            id: 'notes-live-section',
            title: 'Live Section',
            story,
            pageIds: [slide.pageId],
          },
        ],
        presentations: [
          ...(projectModel.presentations ?? []),
          {
            id,
            title: 'Practice repetitions',
            story,
            items: [
              { id: 'notes-first', kind: 'page', pageId: slide.pageId, notes: 'First appearance' },
              {
                id: 'notes-second',
                kind: 'page',
                pageId: slide.pageId,
                notes: 'Second appearance',
              },
              {
                id: 'notes-pinned',
                kind: 'page',
                pageId: slide.pageId,
                versionId: version.versionId,
                notes: 'Pinned appearance',
              },
              { id: 'notes-in-section', kind: 'section', sectionId: 'notes-live-section' },
            ],
          },
        ],
      },
    },
  ]);
  assert.equal(receipt.ok, true);
  const picker = editor.locator('.hd-collection-select');
  await picker.selectOption(id);
  await openPageTools(editor, 'notes');
  const notes = editor.locator('[data-hd-notes-page]');
  const speaker = notes.locator('[data-hd-notes-editor]');
  await until(
    async () => (await speaker.inputValue()) === 'First appearance',
    'First appearance did not open.',
  );
  await notes.locator('[data-hd-notes-next]').click();
  await until(
    async () => (await speaker.inputValue()) === 'Second appearance',
    'Second appearance did not open.',
  );
  const link = notes.getByRole('button', { name: 'Edit notes', exact: true });

  await link.click();
  const organize = editor.locator('[data-hd-project-editor]');
  const first = organize.locator('[data-hd-presentation-item="notes-first"]');
  const second = organize.locator('[data-hd-presentation-item="notes-second"]');
  const secondNotes = second.locator('textarea');
  await secondNotes.waitFor({ timeout: 5500 });
  assert.equal(await secondNotes.evaluate((element) => document.activeElement === element), true);
  assert.equal(await secondNotes.inputValue(), 'Second appearance');
  assert.equal(await first.locator('details').getAttribute('open'), null);

  await first.locator('summary').click();
  await first.locator('textarea').fill('Unsaved first draft');
  await link.click();
  assert.equal(await secondNotes.evaluate((element) => document.activeElement === element), true);
  assert.equal(await first.locator('textarea').inputValue(), 'Unsaved first draft');
  await organize.getByRole('button', { name: 'Discard draft', exact: true }).click();
  await secondNotes.fill('Revised second appearance');

  const savedNotes = async () =>
    (await cli('presentation', id)).pages.slice(0, 3).map((page) => page.data.notes);
  assert.deepEqual(await savedNotes(), [
    'First appearance',
    'Second appearance',
    'Pinned appearance',
  ]);
  await organize.getByRole('button', { name: 'Save project', exact: true }).click();
  await until(
    async () => (await savedNotes())[1] === 'Revised second appearance',
    'The second occurrence notes were not saved.',
  );
  assert.deepEqual(await savedNotes(), [
    'First appearance',
    'Revised second appearance',
    'Pinned appearance',
  ]);
  assert.deepEqual(await fs.readFile(source), originalBytes);

  await notes.locator('[data-hd-notes-next]').click();
  await until(
    async () => (await speaker.inputValue()) === 'Pinned appearance',
    'Pinned notes did not open.',
  );
  assert.equal(await speaker.getAttribute('readonly'), '');
  assert.equal(await link.isDisabled(), true);

  await notes.locator('[data-hd-notes-next]').click();
  await until(
    async () => !(await link.isDisabled()),
    'The repeated Slide from the live Section did not open.',
  );
  const beforeSection = await cli('story-project');
  await setViewport(1040, 680);
  await link.click();
  const sectionEntry = organize.locator('[data-hd-presentation-item="notes-in-section"]');
  const expand = sectionEntry.getByRole('button', {
    name: 'Expand into individual slide references',
  });
  await until(
    () => expand.evaluate((element) => document.activeElement === element),
    'Edit notes did not identify the live Section.',
  );
  await sectionEntry
    .getByText('Expanding this live Section keeps its current slides as fixed entries.', {
      exact: false,
    })
    .waitFor({ timeout: 4000 });
  assert.equal(
    await organize.getByRole('button', { name: 'Save project', exact: true }).isDisabled(),
    true,
  );
  assert.deepEqual(await cli('story-project'), beforeSection);
  assert.deepEqual(await fs.readFile(source), originalBytes);
  const labelFits = await expand.evaluate((button) => {
    const field = button.closest('fieldset').getBoundingClientRect();
    const dock = button.closest('.hd-navigation').getBoundingClientRect();
    const text = new Range();
    text.selectNodeContents(button);
    const bounds = button.getBoundingClientRect();
    return (
      bounds.right <= field.right + 1 &&
      text.getBoundingClientRect().right <= field.right + 1 &&
      bounds.top >= dock.top &&
      bounds.bottom <= dock.bottom + 1
    );
  });
  assert.equal(
    labelFits,
    true,
    'The Expand Section label must fit in the native minimum viewport.',
  );
  await screenshot('notes-live-section');
  await setViewport(1520, 960);
  await picker.selectOption('');
  await openPageTools(editor, 'edit');
  await revealDock(editor, 'navigation', '[data-hd-editor-sidebar="pages"]');
  await editor.locator('[data-hd-editor-sidebar="pages"]').click();
}

try {
  await start();
  await check(
    'New Home profiles show the first-project action in English and Chinese.',
    verifyHomeEntry,
  );
  await check(
    'Home theme is visible, broadcasts to the application and survives new project creation.',
    async () => {
      await home.locator('#ui-theme').selectOption('dark');
      await until(
        async () => (await home.locator('html').getAttribute('data-theme-mode')) === 'dark',
        'Home did not switch theme.',
      );
      await screenshot('home-dark', home);
    },
  );
  await check(
    'Cancel creates no directory and the modal shows the real Unicode project entry.',
    () => newProject('取消 Test', 'guide', true),
  );
  await check(
    'The practice template creates three editable native slides and original SVG media.',
    async () => {
      const project = await newProject('练习 Project', 'guide');
      entry = project.entry;
      editor = project.page;
      const snapshot = await cli('inspect');
      assert.equal(snapshot.pages.length, 3);
      assert.ok(snapshot.pages.every((page) => page.data.elements.length > 0));
      assert.equal(await editor.evaluate(() => window.huandengDesktop.getTheme()), 'dark');
      await screenshot('practice-editor');
    },
  );
  await check(
    'Native modal Undo and Select All target its input without changing the background project.',
    verifyModalEditing,
  );
  await check(
    'Returning Home uses only isolated Recents and switches to continue guidance.',
    verifyReturningHome,
  );
  await check(
    'One-click Project checkpoints include a live unsaved edit and leave unchanged slides untouched.',
    verifyProjectCheckpoints,
  );
  await check(
    'Classic does no Glass rim-map work and switching back restores the genuine optics.',
    verifyClassicOptics,
  );
  await check(
    'F6 and F1 reach each workspace and leave nested Notes, Timeline and read-only files.',
    verifyWorkspaceKeyboard,
  );
  await check(
    'The Notes page opens exactly the selected Presentation occurrence without changing neighboring or pinned notes.',
    verifyOccurrenceNotes,
  );
  await check(
    'Private Paint drafts remain exportable after external Presentation or Main Slide removal.',
    verifyPaintDraftRetention,
  );
  let blank;
  await check(
    'Blank projects stay blank and window layout is shared between two open projects.',
    async () => {
      await activate(editor);
      await showNotes(editor);
      await until(
        async () =>
          JSON.parse(await fs.readFile(path.join(profile, 'preferences.json'), 'utf8')).windowLayout
            ?.notesOpen === true,
        'Opening Story did not persist the shared Notes visibility.',
      );
      blank = await newProject('空白 Project', 'blank');
      const previous = entry;
      entry = blank.entry;
      const snapshot = await cli('inspect');
      entry = previous;
      assert.equal(snapshot.pages.length, 1);
      assert.equal(snapshot.pages[0].data.elements.length, 0);
      await notesEditor(blank.page).waitFor({ state: 'visible' });
      await selectInspector(blank.page, 'properties');
      await until(
        async () =>
          JSON.parse(await fs.readFile(path.join(profile, 'preferences.json'), 'utf8')).windowLayout
            ?.notesOpen === false,
        'Closing Story did not persist the shared Notes visibility.',
      );
      await activate(editor);
      await notesEditor(editor).waitFor({ state: 'hidden' });
    },
  );
  await check(
    'Whole-window close freezes acknowledged projects and a late veto restores all editors.',
    () => verifyCloseVeto(blank.page),
  );
  await check(
    'Retained Agent ink vetoes native tab and window close, then explicit discard permits closing and reopening.',
    () => verifyNativeInkClose(blank),
  );
  await check(
    'A real late Notes update invalidates an earlier final close acknowledgement and survives the native close veto.',
    () => verifyFinalSealGeneration(blank.page),
  );
  await check(
    'A real overlapping external write pauses saving, shows both versions and preserves unrelated remote fields.',
    async () => {
      await conflict(
        'Local note kept after review',
        'External note for comparison',
        'Externally updated title',
      );
      const dialog = editor.locator('[data-hd-conflict-review]');
      assert.equal(
        await dialog.getByRole('button', { name: 'Keep my changes', exact: true }).isEnabled(),
        false,
      );
      assert.equal(await dialog.locator('[data-hd-conflict-side]').count(), 2);
      await screenshot('conflict-review');
      await dialog.getByRole('checkbox').check();
      await dialog.getByRole('button', { name: 'Keep my changes', exact: true }).click();
      await until(
        async () => (await cli('inspect')).pages[0].data.notes === 'Local note kept after review',
        'Conflict resolution was not saved.',
      );
      const snapshot = await cli('inspect');
      assert.ok(
        snapshot.pages[0].data.elements.some(
          (element) => element.content?.text === 'Externally updated title',
        ),
      );
    },
  );
  await check('Using the saved version retains a recoverable local draft.', async () => {
    await conflict('Recover this local note', 'Second external note');
    await editor
      .locator('[data-hd-conflict-review]')
      .getByRole('button', { name: 'Use saved version', exact: true })
      .click();
    await editor.locator('[data-hd-recover-draft]').waitFor();
    assert.equal((await cli('inspect')).pages[0].data.notes, 'Second external note');
    await editor.getByRole('button', { name: 'Recover draft', exact: true }).click();
    assert.equal(
      await editor.locator('[data-hd-notes-editor]').inputValue(),
      'Recover this local note',
    );
    await editor.getByRole('button', { name: 'Review differences', exact: true }).click();
    const recoveredReview = editor.locator('[data-hd-conflict-review]');
    await recoveredReview.getByRole('checkbox').check();
    await recoveredReview.getByRole('button', { name: 'Keep my changes', exact: true }).click();
    await until(
      async () => (await cli('inspect')).pages[0].data.notes === 'Recover this local note',
      'Recovered draft was not saved.',
    );
  });
  await check(
    'An Agent proposal is reviewed as actual slides and an independent page subset requires a new preview.',
    async () => {
      const snapshot = await cli('inspect');
      const file = await requestFile(
        snapshot.pages.slice(0, 2).map((page, index) => ({
          op: 'page.notes.set',
          pageId: page.pageId,
          text: `Proposed note ${index + 1}`,
        })),
      );
      const submitted = await cli('propose', file, '--title', 'Two slide review');
      assert.equal((await cli('inspect')).pages[0].data.notes, 'Recover this local note');
      const agentDetail = await cli('proposals', submitted.proposal.id);
      assert.equal(agentDetail.approvalNonce, undefined);
      await editor.locator('[data-hd-agent-entry]').click();
      await editor
        .locator('[data-hd-agent-report]')
        .getByRole('button', { name: 'Open Activity', exact: true })
        .click();
      await editor.locator('[data-hd-review-proposals]').click();
      const dialog = editor.locator('[data-hd-proposal-inbox]');
      await dialog.getByText('Review only selected slides', { exact: true }).click();
      await dialog.getByRole('checkbox').first().check();
      await dialog.getByRole('button', { name: 'Create selected preview', exact: true }).click();
      await until(
        async () => (await dialog.locator('strong').last().innerText()).includes('(1/2)'),
        'Selected preview was not created.',
      );
      await screenshot('proposal-review');
      await dialog.getByRole('button', { name: 'Accept proposal', exact: true }).click();
      await until(
        async () => (await cli('inspect')).pages[0].data.notes === 'Proposed note 1',
        'Reviewed subset was not saved.',
      );
      const after = await cli('inspect');
      assert.equal(after.pages[1].data.notes, snapshot.pages[1].data.notes);
      const proposals = await cli('proposals');
      assert.ok(proposals.some((item) => item.status === 'accepted'));
      assert.ok(
        proposals.some(
          (item) => item.id === submitted.proposal.id && item.status === 'needs-rebase',
        ),
      );
    },
  );
  await check(
    'Theme, shared layout, saved edits and both projects survive a clean application restart.',
    async () => {
      await application.close();
      application = undefined;
      await start();
      assert.equal(await home.locator('#ui-theme').inputValue(), 'dark');
      editor = await projectView(entry);
      await activate(editor);
      await notesEditor(editor).waitFor({ state: 'visible' });
      assert.equal((await cli('inspect')).pages[0].data.notes, 'Proposed note 1');
      await projectView(blank.entry);
      await screenshot('restarted-editor');
    },
  );
  await check(
    'The native shell refuses to navigate the trusted Editor to a private resource document.',
    async () => {
      const previousUrl = editor.url();
      await editor.evaluate(() => {
        window.location.assign('/__pptd/session');
      });
      await delay(150);
      assert.equal(editor.url(), previousUrl);
      assert.equal(await editor.locator('[data-hd-editor-canvas]').isVisible(), true);
    },
  );
  assert.deepEqual(errors, []);
  report.passed = true;
} catch (error) {
  report.failure = error?.stack ?? String(error);
  report.failureDiagnostics = await captureAcceptanceFailure(application);
  if (editor && !editor.isClosed()) {
    await screenshot('failure').catch(() => {});
    await fs.writeFile(
      path.join(evidence, 'failure-ui.txt'),
      await editor
        .locator('body')
        .innerText()
        .catch(() => ''),
    );
  }
  process.exitCode = 1;
} finally {
  if (application) {
    if (report.failure) application.process().kill();
    await Promise.race([application.close().catch(() => {}), delay(5000)]);
  }
  await fs.writeFile(path.join(evidence, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(
    `${JSON.stringify({
      passed: report.passed,
      checks: checks.length,
      evidence,
      failure: report.failure,
    })}\n`,
  );
  // Electron can leave its automation transport pending after a forced failed-run teardown.
  if (report.failure) process.exit(1);
}
