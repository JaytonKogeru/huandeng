import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const {
  validateNativeControl,
  createNativeControl,
  nativeWindowVisibility,
  restoreNativeWindow,
} = require('./agent-control.cjs');

async function controls() {
  const source = await fs.readFile(path.join(import.meta.dirname, 'main.cjs'), 'utf8');
  const from = source.indexOf('const executeNativeControl = createNativeControl(');
  const to = source.indexOf('function assertSender(', from);
  const project = {
    id: 'A',
    service: { entryPath: path.resolve('example/deck.pptd'), readOnly: false },
  };
  const callbacks = {
    navigate: vi.fn((operation: (active: () => boolean) => unknown) => operation(() => true)),
    navigateNow: vi.fn((operation: () => unknown) => operation()),
    operate: vi.fn((operation: () => unknown) => operation()),
    closeProject: vi.fn(async () => {}),
    loadProject: vi.fn(async (entry: string) => ({ entryPath: entry })),
    createProject: vi.fn(async () => project.service.entryPath),
    markProjectFolder: vi.fn(async () => ({ status: 'marked' })),
    setNativeFullscreen: vi.fn(async (enabled: boolean) => enabled),
  };
  const nativeState = {
    destroyed: false,
    visible: true,
    minimized: false,
    maximized: false,
    fullscreen: false,
    contentSize: [1440, 920],
    bounds: { x: 240, y: 56, width: 1440, height: 920 },
  };
  const nativeWindow = {
    close: vi.fn(),
    isDestroyed: () => nativeState.destroyed,
    isVisible: () => nativeState.visible,
    isMinimized: () => nativeState.minimized,
    isMaximized: () => nativeState.maximized,
    isFullScreen: () => nativeState.fullscreen,
    getContentSize: () => [...nativeState.contentSize],
    getBounds: () => ({ ...nativeState.bounds }),
    getNormalBounds: () => ({ ...nativeState.bounds }),
    restore: vi.fn(() => {
      nativeState.minimized = false;
    }),
    show: vi.fn(() => {
      nativeState.visible = true;
    }),
    setBounds: vi.fn(),
    setFullScreen: vi.fn(),
    maximize: vi.fn(),
    unmaximize: vi.fn(),
  };
  const context = {
    ...callbacks,
    createNativeControl,
    nativeWindowVisibility,
    restoreNativeWindow,
    workspaceState: () => ({ activeId: project.id, projects: [] }),
    editorVersion: 'test',
    currentInterfaceTheme: () => 'system',
    currentInterfaceAppearance: () => 'glass',
    preferences: { snapping: true },
    closing: false,
    path,
    tabs: { activeId: 'A', get: (id: string) => (id === 'A' ? project : undefined) },
    presentationOwner: null as string | null,
    requireProject: (sender: { project?: typeof project }) => {
      if (!sender.project) throw new Error('Open a Project.');
      return sender.project;
    },
    projectLocation: (_parent: string, title: string) => ({ name: title }),
    getCurrentLocale: () => 'en',
    window: nativeWindow,
  };
  const execute = vm.runInNewContext(
    `${source.slice(from, to)}\nexecuteNativeControl;`,
    context,
  ) as (input: unknown, sender?: unknown) => Promise<unknown>;
  return { context, callbacks, project, execute, nativeState };
}

describe('native Agent control boundary', () => {
  it('rejects arbitrary dispatch, unknown fields, relative paths and malformed bounds before invoking a handler', async () => {
    const handler = vi.fn();
    const execute = createNativeControl({ open: handler, bounds: handler });
    for (const input of [
      { action: 'eval', source: 'code' },
      { action: 'open', entryPath: 'relative.pptd' },
      { action: 'open', entryPath: path.resolve('deck.pptd'), force: true },
      { action: 'bounds', bounds: { width: 1300, height: 700, webPreferences: {} } },
      { action: 'bounds', bounds: { width: 1300.5, height: 700 } },
      { action: 'bounds', bounds: { width: 1300, height: 700, x: Infinity } },
    ])
      await expect(execute(input, {})).rejects.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });

  it('routes exact Project close through the existing guarded close function and rejects missing identities', async () => {
    const { execute, callbacks } = await controls();
    await execute({ action: 'close-project', projectId: 'A' });
    expect(callbacks.closeProject).toHaveBeenCalledWith('A');
    expect(callbacks.navigate).toHaveBeenCalledOnce();
    await expect(execute({ action: 'close-project', projectId: 'missing' })).rejects.toThrow(
      'no longer open',
    );
    expect(callbacks.closeProject).toHaveBeenCalledTimes(1);
  });

  it('blocks native open/create during presentation before any Project write', async () => {
    const { execute, context, callbacks } = await controls();
    context.presentationOwner = 'A';
    await expect(execute({ action: 'open', entryPath: path.resolve('deck.pptd') })).rejects.toThrow(
      'End the presentation',
    );
    await expect(
      execute({ action: 'create', directory: path.resolve('parent'), title: 'New' }),
    ).rejects.toThrow('End the presentation');
    expect(callbacks.loadProject).not.toHaveBeenCalled();
    expect(callbacks.createProject).not.toHaveBeenCalled();
  });

  it('preserves read-only folder and active-project fullscreen authority', async () => {
    const { execute, callbacks, project } = await controls();
    project.service.readOnly = true;
    await expect(execute({ action: 'identify-folder' }, { project })).rejects.toThrow('read-only');
    expect(callbacks.markProjectFolder).not.toHaveBeenCalled();
    await expect(
      execute({ action: 'fullscreen', enabled: true }, { project: { ...project, id: 'B' } }),
    ).rejects.toThrow('active Project');
    expect(callbacks.setNativeFullscreen).not.toHaveBeenCalled();
    await expect(execute({ action: 'fullscreen', enabled: false }, { project })).resolves.toBe(
      false,
    );
  });

  it('reports actual native visibility and zero content size independently of remembered bounds', async () => {
    const { execute, context, project, nativeState } = await controls();
    nativeState.visible = false;
    nativeState.minimized = true;
    nativeState.contentSize = [0, 0];
    await expect(
      execute({ action: 'state' }, { project, contents: { getZoomLevel: () => 0 } }),
    ).resolves.toMatchObject({
      window: {
        visible: false,
        minimized: true,
        contentSize: [0, 0],
        bounds: { x: 240, y: 56, width: 1440, height: 920 },
        maximized: false,
        fullscreen: false,
      },
    });
    expect(context.window.show).not.toHaveBeenCalled();
    expect(context.window.restore).not.toHaveBeenCalled();
  });

  it('restores only its target and waits for observed nonzero content before acknowledging', async () => {
    const { execute, context, nativeState } = await controls();
    nativeState.visible = false;
    nativeState.minimized = true;
    nativeState.contentSize = [0, 0];
    vi.useFakeTimers();
    try {
      let settled = false;
      const restored = execute({ action: 'restore' }).then((result) => {
        settled = true;
        return result;
      });
      expect(context.window.restore).toHaveBeenCalledOnce();
      expect(context.window.show).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(100);
      expect(settled).toBe(false);
      nativeState.contentSize = [1440, 0];
      await vi.advanceTimersByTimeAsync(25);
      expect(settled).toBe(false);
      nativeState.contentSize = [1440, 920];
      await vi.advanceTimersByTimeAsync(25);
      await expect(restored).resolves.toEqual({
        visible: true,
        minimized: false,
        contentSize: [1440, 920],
      });
      expect(context.window.restore).toHaveBeenCalledOnce();
      expect(context.window.show).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['normal', 'maximized', 'fullscreen'] as const)(
    'shows a hidden %s window without changing its mode or geometry',
    async (mode) => {
      const { execute, context, nativeState } = await controls();
      nativeState.visible = false;
      nativeState.maximized = mode === 'maximized';
      nativeState.fullscreen = mode === 'fullscreen';
      const before = structuredClone(nativeState);
      await expect(execute({ action: 'restore' })).resolves.toEqual({
        visible: true,
        minimized: false,
        contentSize: [1440, 920],
      });
      expect(nativeState).toEqual({ ...before, visible: true });
      expect(context.window.restore).not.toHaveBeenCalled();
      expect(context.window.show).toHaveBeenCalledOnce();
      expect(context.window.setBounds).not.toHaveBeenCalled();
      expect(context.window.setFullScreen).not.toHaveBeenCalled();
      expect(context.window.maximize).not.toHaveBeenCalled();
      expect(context.window.unmaximize).not.toHaveBeenCalled();
    },
  );

  it('fails with the last actual state after a bounded restore without repeating mutations', async () => {
    const { execute, context, nativeState } = await controls();
    nativeState.visible = false;
    nativeState.minimized = true;
    nativeState.contentSize = [0, 0];
    context.window.restore.mockImplementation(() => {});
    context.window.show.mockImplementation(() => {});
    vi.useFakeTimers();
    try {
      const restored = execute({ action: 'restore' });
      const rejected = expect(restored).rejects.toMatchObject({
        code: 'WINDOW_NOT_READY',
        message: expect.stringContaining('{"visible":false,"minimized":true,"contentSize":[0,0]}'),
      });
      await vi.advanceTimersByTimeAsync(2000);
      await rejected;
      expect(context.window.restore).toHaveBeenCalledOnce();
      expect(context.window.show).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails if its target closes during restore instead of resolving against another window', async () => {
    const { execute, context, nativeState } = await controls();
    nativeState.visible = false;
    nativeState.minimized = true;
    nativeState.contentSize = [0, 0];
    vi.useFakeTimers();
    try {
      const restored = execute({ action: 'restore' });
      const rejected = expect(restored).rejects.toThrow('closed while restoring');
      nativeState.destroyed = true;
      await vi.advanceTimersByTimeAsync(25);
      await rejected;
      expect(context.window.restore).toHaveBeenCalledOnce();
      expect(context.window.show).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the shared trusted-sender and workspace-closing IPC gate', async () => {
    const source = await fs.readFile(path.join(import.meta.dirname, 'main.cjs'), 'utf8');
    const from = source.indexOf('function registerIpc()');
    const to = source.indexOf('function chromeColors()', from);
    const handlers = new Map<string, (event: unknown, input: unknown) => unknown>();
    const invoke = vi.fn();
    const context = {
      ipcMain: {
        handle: (name: string, callback: (event: unknown, input: unknown) => unknown) =>
          handlers.set(name, callback),
        on: vi.fn(),
      },
      assertSender: (event: { trusted?: boolean }) => {
        if (!event.trusted) throw new Error('Untrusted sender');
        return { project: {} };
      },
      requireProject: (sender: unknown) => sender,
      executeNativeControl: invoke,
      closing: false,
    };
    vm.runInNewContext(`${source.slice(from, to)}\nregisterIpc();`, context);
    const handler = handlers.get('huandeng:control-native');
    expect(handler).toBeTypeOf('function');
    expect(() => handler?.({}, { action: 'state' })).toThrow('Untrusted sender');
    context.closing = true;
    expect(() => handler?.({ trusted: true }, { action: 'close-window' })).toThrow(
      'preparing to close',
    );
    expect(invoke).not.toHaveBeenCalled();
    context.closing = false;
    handler?.({ trusted: true }, { action: 'state' });
    expect(invoke).toHaveBeenCalledOnce();
  });

  it('returns cloned validated inputs, preserving explicit false values', () => {
    const input = { action: 'open', entryPath: path.resolve('deck.pptd'), readOnly: false };
    expect(validateNativeControl(input)).toEqual(input);
    expect(validateNativeControl(input)).not.toBe(input);
  });
});
