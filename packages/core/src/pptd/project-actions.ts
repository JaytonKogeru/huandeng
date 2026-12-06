import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv-provider.js';
import type { JsonSchemaType } from '@modelcontextprotocol/sdk/validation/types.js';
import { acquireImage } from './asset-acquisition';
import { type HuandengClient, queryPath } from './client';
import { PptdError } from './types';

type Schema = Record<string, unknown>;
const text = (maximum = 160): Schema => ({
  type: 'string',
  minLength: 1,
  maxLength: maximum,
  pattern: '^[^\\u0000]*$',
});
const schema = (action: string, properties: Record<string, Schema>, required: string[] = []) => ({
  type: 'object' as const,
  properties: { action: { const: action }, ...properties },
  required: ['action', ...required],
  additionalProperties: false,
});
const deck = { deckId: text() };
const binary = {
  ...deck,
  name: text(180),
  base64: { type: 'string', minLength: 1, maxLength: 45 * 1024 * 1024 },
};
export const projectActionSchemas = [
  {
    action: 'redo',
    route: '/redo',
    mutates: true,
    description:
      'Redo using the operationId returned by the previous undo receipt, under its saved history preconditions.',
    inputSchema: schema(
      'redo',
      { ...deck, operationId: text(), requestId: text(), actor: text(100) },
      ['deckId', 'operationId', 'requestId'],
    ),
  },
  {
    action: 'checkpoints.create',
    route: '/checkpoints',
    mutates: true,
    description:
      'Create portable named checkpoints for changed pages using explicit manifest, metadata and every active page renderRevision precondition.',
    inputSchema: schema(
      'checkpoints.create',
      {
        ...deck,
        epoch: text(),
        requestId: text(),
        label: text(200),
        actor: text(100),
        expected: {
          type: 'object',
          properties: {
            manifest: text(100),
            metadata: { type: ['string', 'null'] },
            pages: {
              type: 'object',
              description:
                'Every active Main pageId mapped to its current renderRevision, including referenced asset content.',
              additionalProperties: { type: ['string', 'null'] },
            },
          },
          required: ['manifest', 'metadata', 'pages'],
          additionalProperties: false,
        },
      },
      ['deckId', 'epoch', 'requestId', 'label', 'expected'],
    ),
  },
  {
    action: 'checkpoints.diagnostics',
    route: '/pages/:pageId/versions?view=diagnostics',
    mutates: false,
    description: 'Read named checkpoint integrity diagnostics without restoring.',
    inputSchema: schema('checkpoints.diagnostics', { pageId: text() }, ['pageId']),
  },
  {
    action: 'file.preview',
    route: '/project-file-preview',
    mutates: false,
    description:
      'Read the same bounded project file preview used by Files; project path checks remain enforced.',
    inputSchema: schema('file.preview', { path: text(4096) }, ['path']),
  },
  {
    action: 'recover',
    route: '/recover',
    mutates: true,
    description:
      'Recover a pending writer transaction in this explicit Project; inspect the returned state.',
    inputSchema: schema('recover', { ...deck, epoch: text() }, ['deckId', 'epoch']),
  },
  {
    action: 'cut.read',
    route: '/cut',
    mutates: false,
    description:
      'Read complete saved Cut sheets with metadata revision and optional exact presentation scope.',
    inputSchema: schema('cut.read', { presentationId: text() }),
  },
  {
    action: 'image.import',
    route: '/assets/import',
    mutates: true,
    description:
      'Import bounded original image bytes into this Project; place it with an ordinary document transaction.',
    inputSchema: schema('image.import', binary, ['deckId', 'name', 'base64']),
  },
  {
    action: 'figure.recognize',
    route: '/assets/recognize-local-figure',
    mutates: false,
    description:
      'Run the same local Figure recognition on supplied original bytes. Returned proposals do not modify a slide.',
    inputSchema: schema(
      'figure.recognize',
      { ...binary, base64: { type: 'string', minLength: 1, maxLength: 12 * 1024 * 1024 } },
      ['deckId', 'name', 'base64'],
    ),
  },
  {
    action: 'video.convert-gif',
    route: '/assets/convert-gif',
    mutates: true,
    description:
      'Convert local MP4 bytes with the same concurrency, duration, size and process limits as the UI; import the result without inserting an object.',
    inputSchema: schema(
      'video.convert-gif',
      { ...binary, base64: { type: 'string', minLength: 1, maxLength: 32 * 1024 * 1024 } },
      ['deckId', 'name', 'base64'],
    ),
  },
];

export const projectActionSchema = {
  type: 'object' as const,
  oneOf: projectActionSchemas.map(({ inputSchema }) => inputSchema),
};

const validateProjectAction = new AjvJsonSchemaValidator().getValidator<Record<string, unknown>>(
  projectActionSchema as JsonSchemaType,
);

export async function performProjectAction(client: HuandengClient, input: unknown) {
  const validated = validateProjectAction(input);
  if (!validated.valid) throw new PptdError('INVALID_REQUEST', validated.errorMessage);
  const body = validated.data;
  const definition = projectActionSchemas.find((item) => item.action === body.action);
  if (!definition) throw new PptdError('INVALID_REQUEST', 'Unknown project action.');
  if (body.deckId !== undefined) {
    const current = await client.session();
    if (
      body.deckId !== current.deckId ||
      (body.epoch !== undefined && body.epoch !== current.epoch)
    )
      throw new PptdError('REVISION_CONFLICT', 'The selected Project or writer epoch changed.');
  }
  const { action: _action, ...payload } = body;
  switch (body.action) {
    case 'redo': {
      const { deckId: _deck, ...request } = payload;
      return client.request('/redo', { ...request, actor: request.actor ?? 'agent' });
    }
    case 'checkpoints.create':
      return client.request('/checkpoints', payload);
    case 'checkpoints.diagnostics':
      return client.request(
        `/pages/${encodeURIComponent(String(body.pageId))}/versions?view=diagnostics`,
      );
    case 'file.preview':
      return client.request(queryPath('/project-file-preview', { path: body.path }));
    case 'recover':
      return client.request('/recover', {});
    case 'cut.read':
      return client.request(queryPath('/cut', { presentationId: body.presentationId }));
    case 'image.import':
      return acquireImage(client, payload);
    case 'figure.recognize':
      return client.request('/assets/recognize-local-figure', {
        name: body.name,
        base64: body.base64,
      });
    case 'video.convert-gif':
      return client.request('/assets/convert-gif', { name: body.name, base64: body.base64 });
    default:
      throw new PptdError('INVALID_REQUEST', 'Unsupported project action.');
  }
}
