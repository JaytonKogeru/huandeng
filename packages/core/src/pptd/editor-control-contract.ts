import { desktopCommandSchemas, validateDesktopCommand } from './desktop-command-contract';
import type { EditorCommandDefinition, EditorControlCommand } from './editor-control-types';
import { paintCommandSchema, validatePaintCommand } from './paint-commands';
import { PptdError } from './types';

export const editorCommandSchemas: EditorCommandDefinition[] = [
  ...desktopCommandSchemas,
  {
    type: 'paint.open',
    description:
      'Open the exact Main page artwork in the live Paint workspace; preserve an existing unsaved canvas.',
    inputSchema: {
      type: 'object',
      properties: {
        type: { const: 'paint.open' },
        pageId: { type: 'string', minLength: 1, maxLength: 256 },
        elementId: { type: 'string', minLength: 1, maxLength: 256 },
      },
      required: ['type', 'pageId'],
      additionalProperties: false,
    },
  },
  {
    type: 'paint',
    description:
      'Call the actual embedded Paint engine. Mutations require its current paintRevision. Save uses the normal durable writer and Undo path.',
    inputSchema: {
      type: 'object',
      properties: { type: { const: 'paint' }, command: paintCommandSchema },
      required: ['type', 'command'],
      additionalProperties: false,
    },
  },
];

export function validateEditorControlCommand(value: unknown): EditorControlCommand {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error('An editor command object is required.');
    const command = value as EditorControlCommand;
    if (command.type === 'paint') {
      if (Object.keys(command).some((key) => !['type', 'command'].includes(key)))
        throw new Error('Unexpected Paint wrapper field.');
      return { type: 'paint', command: validatePaintCommand(command.command) };
    }
    if (command.type === 'paint.open') {
      if (Object.keys(command).some((key) => !['type', 'pageId', 'elementId'].includes(key)))
        throw new Error('Unexpected Paint open field.');
      for (const field of ['pageId', 'elementId']) {
        const id = command[field];
        if (
          (field === 'pageId' || id !== undefined) &&
          (typeof id !== 'string' || !id || id.length > 256 || id.includes('\0'))
        )
          throw new Error(`A bounded ${field} is required.`);
      }
      return structuredClone(command);
    }
    return validateDesktopCommand(command) as EditorControlCommand;
  } catch (error) {
    throw new PptdError('INVALID_REQUEST', String((error as Error).message));
  }
}

export const editorRequestSchema = {
  type: 'object',
  properties: {
    requestId: { type: 'string', minLength: 1, maxLength: 160 },
    deckId: { type: 'string' },
    epoch: { type: 'string' },
    clientId: { type: 'string' },
    command: {
      type: 'object',
      description:
        'A closed command shape from huandeng_capabilities.editor.commands. Unknown commands/fields are rejected.',
    },
    expected: {
      type: 'object',
      properties: { pageId: { type: ['string', 'null'] }, pageRevision: { type: 'string' } },
      additionalProperties: false,
    },
  },
  required: ['requestId', 'deckId', 'epoch', 'clientId', 'command'],
  additionalProperties: false,
};
