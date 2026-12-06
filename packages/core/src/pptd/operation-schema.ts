import {
  BUILD_EFFECT_KINDS,
  BUILD_TRIGGERS,
  MAX_BUILD_DELAY_MS,
  MAX_BUILD_EFFECTS,
  MAX_TIMELINE_CUES,
  MAX_TIMELINE_DURATION_MS,
  MAX_TIMELINE_TRACK_KEYFRAMES,
  MAX_TIMELINE_TRACKS,
  TIMELINE_EASINGS,
  TIMELINE_PROPERTIES,
} from './animation-model';
import { MAX_CUT_GROUPS } from './cut-sheet';
import type { PptdOperation } from './types';

export type OperationSchema = Record<string, unknown>;
const id = { type: 'string', minLength: 1 };
const text = { type: 'string' };
const fields = { type: 'object', additionalProperties: true };
const optionalId = { type: ['string', 'null'] };
const list = (items: OperationSchema, maximum?: number): OperationSchema => ({
  type: 'array',
  items,
  ...(maximum === undefined ? {} : { maxItems: maximum }),
});
const object = (
  properties: Record<string, OperationSchema>,
  required = Object.keys(properties),
  additionalProperties = false,
): OperationSchema => ({
  type: 'object',
  properties,
  required,
  additionalProperties,
});
const boundedInteger = (minimum: number, maximum: number) => ({
  type: 'integer',
  minimum,
  maximum,
});
const nativeBounds = {
  type: 'array',
  items: { type: 'number' },
  minItems: 4,
  maxItems: 4,
  description: '[left, top, width, height] in page units.',
};

export const nativeElementSchema = object(
  {
    elementId: id,
    elementType: {
      type: 'string',
      minLength: 1,
      description:
        'Native object type: text, shape, image, group, table, chart, math, icon, video or an existing supported source type.',
    },
    bounds: nativeBounds,
    content: fields,
    rotation: { type: 'number' },
  },
  ['elementId', 'elementType'],
  true,
);

const nativePage = object({ elements: list(nativeElementSchema), notes: text }, ['elements'], true);
const story = object({ purpose: text, audience: text, takeaway: text }, [], true);
const project = object(
  {
    schemaVersion: { const: 1 },
    mainStory: story,
    sections: list(
      object(
        {
          id,
          title: { type: 'string', minLength: 1, maxLength: 240 },
          pageIds: list(id, 20000),
          story,
          frontMatter: { type: 'boolean' },
          startPageId: id,
          range: object({ startPageId: id, endPageId: id }),
        },
        ['id', 'title', 'pageIds'],
      ),
      2000,
    ),
    presentations: list(
      object(
        {
          id,
          title: { type: 'string', minLength: 1, maxLength: 240 },
          story,
          notes: { type: 'string', maxLength: 100000 },
          items: list(
            {
              oneOf: [
                object({ id, kind: { const: 'section' }, sectionId: id }),
                object({ id, kind: { const: 'page' }, pageId: id, versionId: id, notes: text }, [
                  'id',
                  'kind',
                  'pageId',
                ]),
              ],
            },
            20000,
          ),
        },
        ['id', 'title', 'items'],
      ),
      2000,
    ),
  },
  ['schemaVersion', 'sections', 'presentations'],
);

const timeline = {
  oneOf: [
    { type: 'null' },
    object(
      {
        schemaVersion: { const: 1 },
        durationMs: boundedInteger(1, MAX_TIMELINE_DURATION_MS),
        tracks: list(
          object({
            id,
            targetId: id,
            property: { enum: [...TIMELINE_PROPERTIES] },
            keyframes: {
              ...list(
                object({
                  id,
                  timeMs: boundedInteger(0, MAX_TIMELINE_DURATION_MS),
                  value: { type: 'number' },
                  easing: { enum: [...TIMELINE_EASINGS] },
                }),
                MAX_TIMELINE_TRACK_KEYFRAMES,
              ),
              minItems: 1,
            },
          }),
          MAX_TIMELINE_TRACKS,
        ),
        cues: list(
          object({
            id,
            timeMs: boundedInteger(0, MAX_TIMELINE_DURATION_MS),
            label: { type: 'string', maxLength: 200 },
          }),
          MAX_TIMELINE_CUES,
        ),
      },
      ['schemaVersion', 'durationMs', 'tracks'],
    ),
    object({
      schemaVersion: { const: 2 },
      effects: list(
        object(
          {
            id,
            targetId: id,
            kind: { enum: [...BUILD_EFFECT_KINDS] },
            trigger: { enum: [...BUILD_TRIGGERS] },
            durationMs: boundedInteger(0, 60000),
            delayMs: boundedInteger(0, MAX_BUILD_DELAY_MS),
            label: { type: 'string', maxLength: 200 },
            dx: { type: 'number' },
            dy: { type: 'number' },
          },
          ['id', 'targetId', 'kind', 'trigger', 'durationMs', 'delayMs'],
        ),
        MAX_BUILD_EFFECTS,
      ),
    }),
  ],
  description:
    'The writer validates target existence, time ordering, per-property limits and click scheduling against the actual page. Null removes animation.',
};

const cutBounds = {
  type: 'array',
  items: { type: 'number', minimum: -1, maximum: 2 },
  minItems: 4,
  maxItems: 4,
  description:
    '[left, top, width, height] normalized to canvas width/height; left/top -1..1, width/height .001..2. The writer checks each coordinate.',
};
const cutStyle = object(
  {
    bounds: object(
      {
        x: { type: 'number' },
        y: { type: 'number' },
        width: { type: 'number' },
        height: { type: 'number' },
      },
      [],
    ),
    properties: fields,
    hidden: { type: 'boolean' },
  },
  [],
);
const cutStyles = {
  type: 'object',
  additionalProperties: cutStyle,
  description: 'Map from an existing layer ID to its override; unspecified properties inherit.',
};
export const cutSheetSchema = object({
  schemaVersion: { const: 1 },
  sequenceId: {
    ...optionalId,
    description: 'Null for Main Slides; otherwise an existing Presentation ID.',
  },
  groups: list(
    object(
      {
        id,
        title: { type: 'string', minLength: 1, maxLength: 160 },
        scope: {
          oneOf: [
            object({ kind: { const: 'all' } }),
            object({ kind: { const: 'range' }, from: id, to: id }),
            object({ kind: { const: 'pages' }, occurrenceIds: list(id, 2000) }),
          ],
        },
        includeDividers: { type: 'boolean' },
        layers: {
          ...list(
            object(
              {
                id,
                element: {
                  ...nativeElementSchema,
                  properties: {
                    ...(nativeElementSchema.properties as Record<string, OperationSchema>),
                    elementType: { type: 'string', minLength: 1, not: { const: 'group' } },
                    bounds: cutBounds,
                  },
                  required: ['elementId', 'elementType', 'bounds'],
                },
                binding: { enum: ['number', 'fraction', 'progress'] },
                hidden: { type: 'boolean' },
              },
              ['id', 'element'],
            ),
            24,
          ),
          minItems: 1,
        },
        spans: list(object({ id, from: id, to: id, layers: cutStyles }), 100),
        overrides: list(object({ occurrenceId: id, layers: cutStyles }), 2000),
      },
      ['id', 'title', 'scope', 'layers'],
    ),
    MAX_CUT_GROUPS,
  ),
});

const operation = (
  op: PptdOperation['op'],
  properties: Record<string, OperationSchema>,
  required = Object.keys(properties),
  description?: string,
): OperationSchema => ({
  ...object({ op: { const: op }, ...properties }, ['op', ...required]),
  ...(description ? { description } : {}),
});
const page = { pageId: id };
const element = { ...page, elementId: id };

/** Exhaustive public shapes, keyed by the writer's discriminated operation type. */
export const operationSchemas = {
  'project.title.set': operation(
    'project.title.set',
    { title: { type: 'string', minLength: 1, maxLength: 240 } },
    undefined,
    'Requires expected.manifest; renames the Project, preserving its folder.',
  ),
  'project.replace': operation(
    'project.replace',
    { project },
    undefined,
    'Replace the complete current Story/Section/Presentation model with focused edits; preserve unrelated members. Requires metadata and manifest CAS.',
  ),
  'cut.replace': operation(
    'cut.replace',
    { sheet: cutSheetSchema },
    undefined,
    'Replace one complete sequence Cut sheet; other sequences remain unchanged. Requires metadata and manifest CAS; anchors are occurrence IDs.',
  ),
  'element.patch': operation(
    'element.patch',
    { ...element, set: fields, unset: list(text) },
    ['pageId', 'elementId', 'set'],
    'Focused dotted field patches. The writer validates fields and expands group geometry. Requires target page CAS.',
  ),
  'element.add': operation(
    'element.add',
    { ...page, element: nativeElementSchema, afterElementId: optionalId },
    ['pageId', 'element'],
    'Add one native object with a new element ID; preserve project-local asset paths.',
  ),
  'element.remove': operation('element.remove', element),
  'element.reorder': operation(
    'element.reorder',
    { ...page, elementIds: list(id) },
    undefined,
    'Supply every current element ID in complete z-order, including flat group members.',
  ),
  'page.notes.set': operation(
    'page.notes.set',
    { ...page, text },
    undefined,
    'Main-page notes. Presentation-specific notes are on the corresponding project item.',
  ),
  'page.timeline.set': operation('page.timeline.set', { ...page, timeline }),
  'page.transition.set': operation('page.transition.set', {
    ...page,
    transition: {
      oneOf: [
        { type: 'null' },
        object({ schemaVersion: { const: 1 }, kind: { const: 'none' }, durationMs: { const: 0 } }),
        object({
          schemaVersion: { const: 1 },
          kind: { const: 'fade' },
          durationMs: boundedInteger(1, 5000),
        }),
      ],
    },
  }),
  'page.add': operation(
    'page.add',
    {
      page: nativePage,
      afterPageId: optionalId,
      section: object({ id, title: text, frontMatter: { type: 'boolean' } }, ['id', 'title']),
      sectionId: id,
    },
    [],
    'Requires manifest and metadata CAS. section and sectionId are mutually exclusive. Created page identities come from the apply receipt.',
  ),
  'page.duplicate': operation('page.duplicate', { ...page, afterPageId: optionalId }, ['pageId']),
  'page.move': operation('page.move', { ...page, afterPageId: optionalId }, ['pageId']),
  'page.remove': operation('page.remove', page),
  'page.restore': operation('page.restore', { ...page, afterPageId: optionalId }, ['pageId']),
  'page.relink': operation('page.relink', { ...page, path: id }),
  'metadata.patch': operation(
    'metadata.patch',
    { ...page, set: fields, unset: list(text) },
    ['pageId', 'set'],
    'Writable roots: designIntent, elementRoles, components, themeOverride, hidden, reviewAnnotations. The writer enforces required metadata/page/manifest CAS and rejects author approval or identity fields.',
  ),
  'recipe.apply': operation('recipe.apply', { ...page, instanceId: id, params: fields }, [
    'pageId',
    'instanceId',
  ]),
  'recipe.reset': operation(
    'recipe.reset',
    {
      ...page,
      instanceId: id,
      params: fields,
      reset: object(
        {
          slots: list(id),
          groups: list({ enum: ['geometry', 'crop', 'font', 'appearance', 'content', 'asset'] }),
        },
        [],
      ),
    },
    ['pageId', 'instanceId'],
  ),
  'page.version.restore': operation('page.version.restore', { ...page, versionId: id }),
  'history.revert': operation(
    'history.revert',
    { operationId: id },
    undefined,
    'Must be the only operation; the writer verifies unchanged post-revisions.',
  ),
} satisfies Record<PptdOperation['op'], OperationSchema>;

export const operationSchema = { oneOf: Object.values(operationSchemas) };

export const transactionSchema = {
  type: 'object' as const,
  properties: {
    requestId: id,
    deckId: id,
    actor: id,
    originClientId: id,
    expected: object(
      {
        pages: { type: 'object', additionalProperties: text },
        manifest: text,
        metadata: { type: ['string', 'null'] },
      },
      [],
    ),
    operations: { type: 'array', minItems: 1, items: operationSchema },
  },
  required: ['requestId', 'deckId', 'actor', 'expected', 'operations'],
  additionalProperties: false,
};

export function operationSchemaDocument() {
  return {
    schemaVersion: 1,
    authority:
      'PptdStore.preview and PptdStore.commit validate current document state and required revisions.',
    transaction: transactionSchema,
    operations: operationSchemas,
  };
}
