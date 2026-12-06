import { describe, expect, it, vi } from 'vitest';
import type { DesktopAction } from '../../pptd/desktop-command-contract';
import { executeNativeEditorControl } from './editor-control-handler';

describe('native Editor close completion', () => {
  it('waits for a different Project to actually close and propagates its loading veto', async () => {
    let rejectClose!: (error: Error) => void;
    const pending = new Promise<void>((_resolve, reject) => {
      rejectClose = reject;
    });
    const invoke = vi.fn(async (action: DesktopAction) =>
      action.action === 'state' ? { projectId: 'caller' } : pending,
    );
    const deferredFailure = vi.fn();
    let settled = false;
    const operation = executeNativeEditorControl(
      { type: 'desktop', action: 'close-project', projectId: 'other' },
      invoke,
      deferredFailure,
    );
    void operation.then(
      () => {
        settled = true;
      },
      () => {
        settled = true;
      },
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(invoke).toHaveBeenLastCalledWith({ action: 'close-project', projectId: 'other' });
    expect(settled).toBe(false);
    rejectClose(new Error('The Project is still loading. Wait before closing it.'));
    await expect(operation).rejects.toThrow('still loading');
    expect(deferredFailure).not.toHaveBeenCalled();
  });

  it('reports closed only after a different Project close succeeds', async () => {
    const invoke = vi.fn(async (action: DesktopAction) =>
      action.action === 'state' ? { projectId: 'caller' } : undefined,
    );
    const result = await executeNativeEditorControl(
      { type: 'desktop', action: 'close-project', projectId: 'other' },
      invoke,
      vi.fn(),
    );
    expect(result).toEqual({ result: { closed: true, projectId: 'other' } });
    expect(invoke.mock.calls.map(([action]) => action.action)).toEqual(['state', 'close-project']);
  });

  it('defers disposal of the requesting Project until receipt acknowledgement and exposes a veto', async () => {
    const invoke = vi.fn(async (action: DesktopAction) => {
      if (action.action === 'state') return { projectId: 'caller' };
      throw new Error('Save or discard the pending drafts before closing this project.');
    });
    const reportError = vi.fn();
    const result = await executeNativeEditorControl(
      { type: 'desktop', action: 'close-project', projectId: 'caller' },
      invoke,
      reportError,
    );
    expect(result.result).toMatchObject({
      accepted: true,
      completion: 'observe-project-discovery',
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(reportError).not.toHaveBeenCalled();
    await result.afterAcknowledged?.();
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(reportError).toHaveBeenCalledWith(
      'Save or discard the pending drafts before closing this project.',
    );
  });

  it('defers whole-window close without guessing an unavailable Project identity', async () => {
    const invoke = vi.fn(async () => undefined);
    const result = await executeNativeEditorControl(
      { type: 'desktop', action: 'close-window' },
      invoke,
      vi.fn(),
    );
    expect(invoke).not.toHaveBeenCalled();
    await result.afterAcknowledged?.();
    expect(invoke).toHaveBeenCalledWith({ action: 'close-window' });
    const invalidIdentity = vi.fn(async () => ({ projectId: null }));
    await expect(
      executeNativeEditorControl(
        { type: 'desktop', action: 'close-project', projectId: 'caller' },
        invalidIdentity,
        vi.fn(),
      ),
    ).rejects.toThrow('identity is unavailable');
    expect(invalidIdentity).toHaveBeenCalledTimes(1);
  });
});
