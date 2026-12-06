import {
  type DesktopAction,
  type DesktopEditorCommand,
  validateDesktopCommand,
} from '../../pptd/desktop-command-contract';
import type { EditorControlExecution } from '../../pptd/editor-control-types';

export type EditorControlHandlers = {
  [Type in DesktopEditorCommand['type']]: (
    command: Extract<DesktopEditorCommand, { type: Type }>,
  ) => unknown | Promise<unknown>;
};

/** Dispatch already supported operations; never interpret a selector, script, or keyboard event. */
export async function executeDesktopEditorCommand(
  input: unknown,
  handlers: EditorControlHandlers,
): Promise<unknown> {
  const command = validateDesktopCommand(input);
  switch (command.type) {
    case 'state.read':
      return handlers['state.read'](command);
    case 'fonts.read':
      return handlers['fonts.read'](command);
    case 'companion.read':
      return handlers['companion.read'](command);
    case 'selection.set':
      return handlers['selection.set'](command);
    case 'workspace.set':
      return handlers['workspace.set'](command);
    case 'preferences.set':
      return handlers['preferences.set'](command);
    case 'presentation':
      return handlers.presentation(command);
    case 'video':
      return handlers.video(command);
    case 'document.save':
      return handlers['document.save'](command);
    case 'document.history':
      return handlers['document.history'](command);
    case 'clipboard':
      return handlers.clipboard(command);
    case 'desktop':
      return handlers.desktop(command);
  }
}

/** Only disposal of the requesting renderer needs an acceptance receipt before execution. */
export async function executeNativeEditorControl(
  command: Extract<DesktopEditorCommand, { type: 'desktop' }>,
  invoke: (action: DesktopAction) => Promise<unknown>,
  onDeferredFailure: (message: string) => void,
): Promise<EditorControlExecution> {
  const { type: _type, ...action } = command;
  let terminal = command.action === 'close-window';
  if (command.action === 'close-project') {
    const state = (await invoke({ action: 'state' })) as { projectId?: unknown } | null;
    if (!state || typeof state.projectId !== 'string' || !state.projectId)
      throw new Error('The requesting native Project identity is unavailable.');
    terminal = state.projectId === command.projectId;
  }
  if (terminal) {
    return {
      result: { accepted: true, completion: 'observe-project-discovery', action: command.action },
      afterAcknowledged: async () => {
        try {
          await invoke(action);
        } catch (error) {
          onDeferredFailure(error instanceof Error ? error.message : String(error));
        }
      },
    };
  }
  const result = await invoke(action);
  return {
    result:
      command.action === 'close-project' ? { closed: true, projectId: command.projectId } : result,
  };
}
