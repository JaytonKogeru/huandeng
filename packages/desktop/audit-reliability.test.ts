import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { closeWorkspace } = require('./close-workspace.cjs');
const directory = import.meta.dirname;
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe('workspace shutdown', () => {
  it('freezes every project before save and revalidates after preferences settle', async () => {
    const gate = deferred();
    const entered = deferred();
    const frozen = new Set<string>();
    const events: string[] = [];
    const calls = new Map<string, number>();
    const closing = closeWorkspace(['A', 'B'], {
      freeze: async (id: string) => {
        frozen.add(id);
        events.push('freeze ' + id);
      },
      flush: async (id: string) => {
        calls.set(id, (calls.get(id) ?? 0) + 1);
        expect([...frozen]).toEqual(['A', 'B']);
        events.push('flush ' + id);
        if (id === 'B' && calls.get(id) === 1) {
          entered.resolve();
          await gate.promise;
        }
      },
      save: async () => {
        events.push('preferences');
      },
      close: () => {
        events.push('close');
      },
      resume: () => {
        throw new Error('Unexpected resume');
      },
    });
    await entered.promise;
    expect(frozen.has('A')).toBe(true);
    expect(events).not.toContain('close');
    gate.resolve();
    await closing;
    expect(events).toEqual([
      'freeze A',
      'freeze B',
      'flush A',
      'flush B',
      'preferences',
      'flush A',
      'flush B',
      'close',
    ]);
  });

  it('waits for late freeze acknowledgements before resuming after an early veto', async () => {
    const late = deferred();
    const frozen = new Set<string>();
    const close = vi.fn();
    const pending = closeWorkspace(['A', 'B'], {
      freeze: async (id: string) => {
        if (id === 'A') throw new Error('Renderer unavailable');
        await late.promise;
        frozen.add(id);
      },
      flush: vi.fn(),
      save: vi.fn(),
      close,
      resume: async (id: string) => {
        frozen.delete(id);
      },
    });
    const rejected = expect(pending).rejects.toThrow('Renderer unavailable');
    late.resolve();
    await rejected;
    expect([...frozen]).toEqual([]);
    expect(close).not.toHaveBeenCalled();
  });

  it('vetoes and resumes all projects when asynchronous work becomes dirty after its first ACK', async () => {
    const frozen = new Set<string>();
    let lateDraft = false;
    const close = vi.fn();
    await expect(
      closeWorkspace(['A', 'B'], {
        freeze: async (id: string) => {
          frozen.add(id);
        },
        flush: async (id: string) => {
          if (id === 'A' && lateDraft) throw new Error('Unsaved auxiliary draft');
        },
        save: async () => {
          lateDraft = true;
        },
        close,
        resume: async (id: string) => {
          frozen.delete(id);
        },
      }),
    ).rejects.toThrow('Unsaved auxiliary draft');
    expect([...frozen]).toEqual([]);
    expect(close).not.toHaveBeenCalled();
  });

  it('blocks renderer input while frozen and restores existing focus and inertness on veto', async () => {
    const ipc = new EventEmitter() as EventEmitter & { send: ReturnType<typeof vi.fn> };
    ipc.send = vi.fn();
    const focus = vi.fn();
    const element = { isConnected: true, blur: vi.fn(), focus };
    const document = { documentElement: { inert: false }, activeElement: element };
    const window = new EventTarget();
    let handled = 0;
    vm.runInNewContext(await fs.readFile(path.join(directory, 'preload.cjs'), 'utf8'), {
      require: () => ({
        ipcRenderer: ipc,
        contextBridge: { exposeInMainWorld: vi.fn() },
        webUtils: {},
      }),
      window,
      document,
      Event,
      process: { platform: 'win32' },
      setTimeout,
    });
    window.addEventListener('keydown', () => {
      handled++;
    });
    ipc.emit('huandeng:prepare-close', {}, 'prepare-A');
    const input = new Event('keydown', { cancelable: true });
    window.dispatchEvent(input);
    expect(input.defaultPrevented).toBe(true);
    expect(handled).toBe(0);
    expect(document.documentElement.inert).toBe(true);
    expect(ipc.send).toHaveBeenCalledWith('huandeng:before-leave-result', {
      requestId: 'prepare-A',
      ok: true,
    });
    ipc.emit('huandeng:closing-changed', {}, false);
    window.dispatchEvent(new Event('keydown', { cancelable: true }));
    expect(handled).toBe(1);
    expect(document.documentElement.inert).toBe(false);
    expect(focus).toHaveBeenCalledOnce();
  });
});

async function mainFunction(
  start: string,
  end: string,
  globals: Record<string, unknown>,
  file = 'main.cjs',
) {
  const source = await fs.readFile(path.join(directory, file), 'utf8');
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error('Desktop handler not found');
  return vm.runInNewContext(
    source.slice(from, to) + '\n' + start.match(/function (\w+)/)?.[1],
    globals,
  );
}

describe('desktop command and open targets', () => {
  it('routes modal editing to the focused native input, never the background project', async () => {
    const modal = { id: 2, isDestroyed: () => false, send: vi.fn() };
    const project = { view: { webContents: { id: 1, send: vi.fn() } } };
    const editNative = vi.fn();
    const edit = await mainFunction('function editCommand(', 'function closeCurrentDocument(', {
      closing: false,
      window: { isEnabled: () => false },
      webContents: { getFocusedWebContents: () => modal },
      tabs: { active: project, forContents: () => undefined },
      editNative,
      focusedPaintFrame: () => false,
    });
    edit('undo');
    expect(editNative).toHaveBeenCalledWith('undo', modal);
    expect(modal.send).not.toHaveBeenCalled();
    expect(project.view.webContents.send).not.toHaveBeenCalled();
  });

  it('reuses read-only lock recovery with the original activation intent', async () => {
    const activate = () => true;
    const loadProject = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('Locked'), { code: 'WRITER_LOCKED' }))
      .mockResolvedValueOnce({ entryPath: 'a' });
    const open = await mainFunction(
      'async function openProjectInteractive(',
      'async function showHome(',
      {
        closing: false,
        window: { isDestroyed: () => false },
        navigation: { activation: () => activate },
        loadProject,
        path,
        desktopText: (value: string) => value,
        dialog: { showMessageBox: async () => ({ response: 0 }) },
      },
    );
    await open('a');
    expect(loadProject).toHaveBeenNthCalledWith(2, 'a', { readOnly: true, activate });
  });

  it('does not activate a read-only retry after a newer project selection', async () => {
    let current = true;
    const activate = () => current;
    const loadProject = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('Locked'), { code: 'WRITER_LOCKED' }));
    const open = await mainFunction(
      'async function openProjectInteractive(',
      'async function showHome(',
      {
        closing: false,
        window: { isDestroyed: () => false },
        navigation: { activation: () => activate },
        loadProject,
        path,
        desktopText: (value: string) => value,
        dialog: {
          showMessageBox: async () => {
            current = false;
            return { response: 0 };
          },
        },
      },
    );
    await open('a');
    expect(loadProject).toHaveBeenCalledOnce();
  });
});

describe('welcome initialization', () => {
  it('does not restore an old locale after a broadcast or slow recents response', async () => {
    let resolveLocale!: (value: string) => void;
    let resolveRecents!: (value: unknown[]) => void;
    const applied: string[] = [];
    const source = await fs.readFile(path.join(directory, 'welcome.js'), 'utf8');
    const start = source.indexOf('void (desktop.getLocale?.()');
    expect(start).toBeGreaterThan(0);
    const context = {
      desktop: {
        getLocale: () =>
          new Promise<string>((resolve) => {
            resolveLocale = resolve;
          }),
        recentProjects: () =>
          new Promise<unknown[]>((resolve) => {
            resolveRecents = resolve;
          }),
      },
      localeBroadcast: false,
      locale: 'en',
      recentProjects: [],
      applyLocale: (value: string) => applied.push(value),
      renderProjects: vi.fn(),
      statusElement: { textContent: '', dataset: {} },
      errorMessage: String,
    };
    vm.runInNewContext(source.slice(start), context);
    context.localeBroadcast = true;
    context.applyLocale('zh-CN');
    resolveLocale('en');
    resolveRecents([]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(applied).toEqual(['zh-CN']);
    expect(context.renderProjects).toHaveBeenCalledOnce();
  });
});

describe('desktop view state and writer attachment', () => {
  it('preserves focus on a tab Close button during save-state reports', async () => {
    const makeNode = () => ({
      dataset: {},
      title: '',
      setAttribute: vi.fn(),
      scrollIntoView: vi.fn(),
      focus: vi.fn(),
    });
    const close = {
      ...makeNode(),
      isConnected: true,
      tabIndex: 0,
      closest: () => ({ dataset: { projectId: 'A' } }),
    };
    const children = new Map(
      ['.project-mark', '.project-title', '.project-state'].map((name) => [name, makeNode()]),
    );
    children.set('.close', close);
    const document = {
      hasFocus: () => true,
      activeElement: close,
      documentElement: { lang: '' },
      body: { dataset: {} },
      querySelector: () => makeNode(),
    };
    const tab = {
      ...makeNode(),
      tabIndex: 0,
      querySelector: (selector: string) => children.get(selector),
    };
    tab.focus = vi.fn(() => {
      document.activeElement = tab as unknown as typeof close;
    });
    const source = await fs.readFile(path.join(directory, 'workspace-shell.js'), 'utf8');
    const from = source.indexOf('function render(state)');
    const to = source.indexOf('function updateDrop(', from);
    const state = {
      activeId: 'A',
      tabLayout: { orientation: 'horizontal', collapsed: false },
      projects: [{ id: 'A', title: 'Project A', entryPath: 'a', saving: true }],
    };
    const context = {
      current: state,
      dragState: null,
      focusIntent: null,
      document,
      locale: 'en',
      label: (english: string) => english,
      tabNodes: new Map([['A', tab]]),
      tabs: { ...makeNode(), children: [tab] },
      home: makeNode(),
      menu: makeNode(),
      open: makeNode(),
      layoutButton: makeNode(),
      collapseButton: makeNode(),
      caption: makeNode(),
      desktop: { platform: 'win32' },
      projectState: () => ['saving', 'Saving'],
      projectMark: () => 'A',
      renderedActive: 'A',
      renderedLayout: 'horizontal:false',
    };
    const render = vm.runInNewContext(source.slice(from, to) + '\nrender', context);
    render(state);
    expect(document.activeElement).toBe(close);
    expect(tab.focus).not.toHaveBeenCalled();
  });

  it.each([undefined, ['live-drawing']])(
    'rejects protocol-2 writers missing required capabilities: %j',
    async (capabilities) => {
      const existing = await mainFunction(
        'async function existingService(',
        'async function coreLauncher(',
        {
          desktopText: (value: string) => value,
          discoveryFiles: async () => ['record'],
          readDiscoveryRecord: async () => ({ protocol: 2, url: 'http://127.0.0.1:1' }),
          readSession: async () => ({ desktopProtocol: 2, writable: true, capabilities }),
        },
        'service.cjs',
      );
      await expect(existing('a', false)).rejects.toThrow();
    },
  );

  it('attaches a current CLI writer without inventing Tablet availability', async () => {
    const capabilities = ['live-drawing', 'proposals', 'selection-leases', 'close-guard'];
    const existing = await mainFunction(
      'async function existingService(',
      'async function coreLauncher(',
      {
        desktopText: (value: string) => value,
        discoveryFiles: async () => ['record'],
        readDiscoveryRecord: async () => ({ protocol: 2, url: 'http://127.0.0.1:1' }),
        readSession: async () => ({ desktopProtocol: 2, writable: true, title: 'A', capabilities }),
      },
      'service.cjs',
    );
    expect(await existing('a', false)).toMatchObject({ owned: false, capabilities });
  });
});
