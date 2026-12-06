import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { closeWorkspace } = require('./close-workspace.cjs');

describe('v0.28.2 close commit barrier', () => {
  it('vetoes an acknowledgement invalidated while another renderer seals', async () => {
    const generations = new Map([
      ['A', 0],
      ['B', 0],
    ]);
    const resumed: string[] = [];
    const close = vi.fn();
    await expect(
      closeWorkspace(['A', 'B'], {
        freeze: async () => {},
        flush: async () => {},
        save: async () => {},
        seal: async (id: string) => {
          const generation = generations.get(id);
          if (id === 'B') {
            await Promise.resolve();
            generations.set('A', 1);
          }
          return generation;
        },
        validate: (id: string, generation: number) => {
          if (generation !== generations.get(id)) throw new Error('Late draft');
        },
        close,
        resume: async (id: string) => {
          resumed.push(id);
        },
      }),
    ).rejects.toThrow('Late draft');
    expect(close).not.toHaveBeenCalled();
    expect(resumed.sort()).toEqual(['A', 'B']);
  });

  it('waits for every seal before releasing fences after one renderer vetoes', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const events: string[] = [];
    const closing = closeWorkspace(['A', 'B'], {
      freeze: async () => {},
      flush: async () => {},
      save: async () => {},
      seal: async (id: string) => {
        if (id === 'A') throw new Error('Dirty');
        await gate;
        events.push('B sealed');
      },
      validate: () => {},
      close: vi.fn(),
      resume: async (id: string) => {
        events.push(id + ' resumed');
      },
    });
    const rejected = expect(closing).rejects.toThrow('Dirty');
    await Promise.resolve();
    expect(events).toEqual([]);
    release();
    await rejected;
    expect(events).toEqual(['B sealed', 'A resumed', 'B resumed']);
  });

  it('validates all generations immediately before disposal without another await', async () => {
    const events: string[] = [];
    await closeWorkspace(['A', 'B'], {
      freeze: async () => {},
      flush: async () => {},
      save: async () => {},
      seal: async () => 7,
      validate: (id: string, generation: number) => {
        expect(generation).toBe(7);
        events.push('validate ' + id);
        queueMicrotask(() => events.push('later'));
      },
      close: () => {
        events.push('close');
      },
      resume: vi.fn(),
    });
    expect(events.slice(0, 3)).toEqual(['validate A', 'validate B', 'close']);
  });
});

describe('v0.28.2 presentation navigation', () => {
  it('blocks New/Open navigation menu actions throughout presentation mode', async () => {
    const source = await fs.readFile(path.join(import.meta.dirname, 'main.cjs'), 'utf8');
    const from = source.indexOf('function menuAction(');
    const to = source.indexOf('const nativeEditCommands', from);
    const window = { isEnabled: () => true };
    const navigate = vi.fn(() => Promise.resolve());
    const operate = vi.fn(() => Promise.resolve());
    const context = {
      closing: false,
      presentationOwner: 'A',
      window,
      BrowserWindow: { getFocusedWindow: () => window },
      navigate,
      operate,
      showError: vi.fn(),
    };
    const action = vm.runInNewContext(source.slice(from, to) + '\nmenuAction', context);
    action(vi.fn(), true)();
    expect(navigate).not.toHaveBeenCalled();
    action(vi.fn(), false)();
    expect(operate).toHaveBeenCalledOnce();
    context.presentationOwner = null as unknown as string;
    navigate.mockResolvedValue(undefined);
    action(vi.fn(), true)();
    expect(navigate).toHaveBeenCalledOnce();
  });
});

describe('v0.28.2 renderer acknowledgement wiring', () => {
  it('reports close generations synchronously and refuses a dirty final seal', async () => {
    const { EventEmitter } = await import('node:events');
    const ipc = new EventEmitter() as InstanceType<typeof EventEmitter> & {
      send: ReturnType<typeof vi.fn>;
    };
    ipc.send = vi.fn();
    let api: any;
    const window = new EventTarget();
    const document = { documentElement: { inert: false }, activeElement: null };
    vm.runInNewContext(await fs.readFile(path.join(import.meta.dirname, 'preload.cjs'), 'utf8'), {
      require: () => ({
        ipcRenderer: ipc,
        contextBridge: {
          exposeInMainWorld: (_name: string, value: unknown) => {
            api = value;
          },
        },
        webUtils: {},
      }),
      window,
      document,
      Event,
      process: { platform: 'win32' },
      setTimeout,
    });
    api.reportCloseState({ generation: 1, dirty: false });
    expect(ipc.send).toHaveBeenLastCalledWith('huandeng:close-state', {
      generation: 1,
      dirty: false,
    });
    let makeDirty = false;
    api.onBeforeLeave(async ({ phase }: { phase: string }) => {
      expect(phase).toBe('seal');
      await Promise.resolve();
      api.reportCloseState({ generation: 2, dirty: makeDirty });
    });
    ipc.emit('huandeng:before-leave', {}, 'first', 'seal');
    await vi.waitFor(() =>
      expect(ipc.send).toHaveBeenCalledWith('huandeng:before-leave-result', {
        requestId: 'first',
        ok: true,
        closeGeneration: 2,
        phase: 'seal',
      }),
    );
    makeDirty = true;
    ipc.emit('huandeng:before-leave', {}, 'second', 'seal');
    await vi.waitFor(() =>
      expect(ipc.send).toHaveBeenCalledWith('huandeng:before-leave-result', {
        requestId: 'second',
        ok: false,
        message: expect.stringContaining('changed'),
      }),
    );
  });

  it('checks both generation and writer-lease freshness before main-process disposal', async () => {
    const source = await fs.readFile(path.join(import.meta.dirname, 'main.cjs'), 'utf8');
    const from = source.indexOf('function validateProjectClose(');
    const to = source.indexOf('async function resumeProjectClose(', from);
    const validate = vm.runInNewContext(source.slice(from, to) + '\nvalidateProjectClose', {});
    const project = {
      closeLeaseExpiresAt: Date.now() + 10000,
      closeState: { generation: 9, dirty: false },
    };
    expect(() => validate(project, { closeGeneration: 8 })).toThrow('changed');
    expect(() => validate(project, { closeGeneration: 9 })).not.toThrow();
    project.closeState.dirty = true;
    expect(() => validate(project, { closeGeneration: 9 })).toThrow('changed');
    project.closeState.dirty = false;
    project.closeLeaseExpiresAt = Date.now();
    expect(() => validate(project, { closeGeneration: 9 })).toThrow('expired');
  });

  it('routes cold startup through the interactive writer-lock recovery path', async () => {
    const source = await fs.readFile(path.join(import.meta.dirname, 'main.cjs'), 'utf8');
    const from = source.indexOf('const startupRestore = createProjectRestore(');
    const to = source.indexOf('const navigation =', from);
    const interactive = vi.fn();
    const restore = vm.runInNewContext(source.slice(from, to) + '\nstartupRestore', {
      createProjectRestore: (options: unknown) => options,
      operate: vi.fn(),
      openProjectInteractive: interactive,
      showHome: vi.fn(),
      log: vi.fn(),
    });
    expect(restore.loadProject).toBe(interactive);
  });
});
