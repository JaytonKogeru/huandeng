import { describe, expect, it, vi } from 'vitest';
import {
  type EditorControlHandlers,
  executeDesktopEditorCommand,
} from '../app/lib/editor-control-handler';
import { desktopCommandSchemas, validateDesktopCommand } from './desktop-command-contract';

describe('typed live Editor commands', () => {
  it.each([
    { type: 'workspace.set', scale: NaN },
    { type: 'workspace.set', inspectorWidth: 900 },
    { type: 'workspace.set', script: 'arbitrary code' },
    { type: 'selection.set', pageId: 'page', elementIds: ['same', 'same'] },
    {
      type: 'selection.set',
      pageId: 'page',
      elementIds: Array.from({ length: 257 }, (_, n) => String(n)),
    },
    { type: 'preferences.set', theme: 'transparent' },
    { type: 'preferences.set', snapping: 'false' },
    { type: 'presentation', action: 'seek' },
    { type: 'presentation', action: 'pause', timeMs: 9 },
    { type: 'presentation', action: 'blackout' },
    { type: 'desktop', action: 'create', directory: '/tmp' },
    { type: 'desktop', action: 'zoom', zoom: 5 },
    { type: 'desktop', action: 'close-project', projectId: 'A', force: true },
    { type: 'desktop', action: 'bounds', bounds: { width: 1, height: 680 } },
    { type: 'clipboard', action: 'read', format: 'rich' },
    { type: 'video', pageId: 'p', elementId: 'v', action: 'seek' },
    { type: 'video', pageId: 'p', elementId: 'v', action: 'play', volume: 0.5 },
    { type: 'video', pageId: 'p', elementId: 'v', action: 'settings', volume: 1.5 },
    { type: 'video', pageId: 'p', elementId: 'v', scope: 'presentation', action: 'open' },
    { type: 'companion.read', grant: true },
    { type: 'workspace.set', scroll: { left: -1, top: 0 } },
    { type: 'proposal.accept' },
    { type: 'eval', code: '1+1' },
  ])('rejects unsupported or unsafe input before dispatch: %j', async (input) => {
    const handler = vi.fn();
    const handlers = Object.fromEntries(
      desktopCommandSchemas.map(({ type }) => [type, handler]),
    ) as unknown as EditorControlHandlers;
    await expect(executeDesktopEditorCommand(input, handlers)).rejects.toThrow();
    expect(handler).not.toHaveBeenCalled();
  });

  it('keeps explicit false/null and stable target identities without mutating the caller', () => {
    const input = {
      type: 'selection.set',
      pageId: 'P',
      presentationId: null,
      elementIds: ['object'],
    };
    const checked = validateDesktopCommand(input);
    expect(checked).toEqual(input);
    expect(checked).not.toBe(input);
    expect(validateDesktopCommand({ type: 'preferences.set', snapping: false })).toEqual({
      type: 'preferences.set',
      snapping: false,
    });
    expect(
      validateDesktopCommand({
        type: 'desktop',
        action: 'move-project',
        projectId: 'A',
        beforeId: null,
      }),
    ).toMatchObject({ beforeId: null });
  });

  it('returns the actual handler result and propagates async failures', async () => {
    const handler = vi.fn(async () => ({ generation: 7, saved: true }));
    const handlers = Object.fromEntries(
      desktopCommandSchemas.map(({ type }) => [type, handler]),
    ) as unknown as EditorControlHandlers;
    await expect(executeDesktopEditorCommand({ type: 'document.save' }, handlers)).resolves.toEqual(
      { generation: 7, saved: true },
    );
    handler.mockRejectedValueOnce(new Error('Unresolved retained ink'));
    await expect(executeDesktopEditorCommand({ type: 'document.save' }, handlers)).rejects.toThrow(
      'Unresolved retained ink',
    );
  });
});
