import { createHash } from 'node:crypto';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv-provider.js';
import type { JsonSchemaType } from '@modelcontextprotocol/sdk/validation/types.js';
import type { Alignment } from '../app/lib/inspector/geometry';
import {
  arrangeElementBounds,
  distributeElementBounds,
  rootSelectedElements,
} from '../app/lib/pptd-geometry';
import { selectionRemovalIds } from '../app/lib/pptd-keyboard';
import {
  type LayerDirection,
  reorderElementIds,
  type TextFormatCommand,
  textFormatPatches,
  textPropertyPatch,
} from '../app/lib/pptd-object-actions';
import { assertJsonValue, isRecord } from './codec';
import { buildGroup, duplicateElements, groupChildren, ungroupOperations } from './grouping';
import { changeTableSize, editTableCell, mergeTableCells, splitTableCell } from './table-edit';
import { copiedTimelineTracks, knownTimeline, timelineTargetIds } from './timeline-operations';
import {
  type Bounds,
  type DeckSnapshot,
  type PptdElement,
  PptdError,
  type PptdOperation,
  type TransactionRequest,
} from './types';

type Selection = { elementIds: string[] };
type Cell = { row: number; column: number };
export type AuthoringAction =
  | ({ kind: 'group'; groupId?: string } & Selection)
  | ({ kind: 'ungroup' | 'remove' } & Selection)
  | ({ kind: 'duplicate'; offset?: number } & Selection)
  | ({
      kind: 'copy';
      targetPageId: string;
      targetPageRevision: string;
      offset?: number;
      removeSource?: boolean;
    } & Selection)
  | { kind: 'transform'; elementId: string; bounds?: Bounds; rotation?: number }
  | ({ kind: 'align'; alignment: Alignment; reference: 'selection' | 'slide' } & Selection)
  | ({ kind: 'distribute'; axis: 'x' | 'y' } & Selection)
  | ({ kind: 'order'; direction: LayerDirection } & Selection)
  | ({ kind: 'text.format'; command: TextFormatCommand } & Selection)
  | { kind: 'text.patch'; elementId: string; set: Record<string, unknown> }
  | {
      kind: 'table.resize';
      elementId: string;
      dimension: 'row' | 'column';
      index: number;
      operation: 'insert' | 'remove';
    }
  | ({ kind: 'table.cell'; elementId: string; fields: Record<string, unknown> } & Cell)
  | { kind: 'table.merge'; elementId: string; start: Cell; end: Cell }
  | ({ kind: 'table.split'; elementId: string } & Cell);

export interface AuthoringPlanRequest {
  requestId: string;
  deckId: string;
  actor: string;
  pageId: string;
  pageRevision: string;
  action: AuthoringAction;
}

const text = { type: 'string', minLength: 1, maxLength: 256 };
const number = { type: 'number', minimum: -1_000_000, maximum: 1_000_000 };
const cell = {
  type: 'object',
  properties: { row: { type: 'integer', minimum: 0 }, column: { type: 'integer', minimum: 0 } },
  required: ['row', 'column'],
  additionalProperties: false,
};
const fields = { type: 'object' };
const selection = {
  elementIds: { type: 'array', minItems: 1, maxItems: 2000, uniqueItems: true, items: text },
};
const action = (
  kind: AuthoringAction['kind'],
  properties: Record<string, object>,
  required = Object.keys(properties),
) => ({
  type: 'object',
  properties: { kind: { const: kind }, ...properties },
  required: ['kind', ...required],
  additionalProperties: false,
});

/** Shapes describe the public planner; the real writer still validates every resulting transaction. */
export const authoringActionSchemas = [
  action('group', { ...selection, groupId: text }, ['elementIds']),
  action('ungroup', selection),
  action('remove', selection),
  action('duplicate', { ...selection, offset: number }, ['elementIds']),
  action(
    'copy',
    {
      ...selection,
      targetPageId: text,
      targetPageRevision: text,
      offset: number,
      removeSource: { type: 'boolean' },
    },
    ['elementIds', 'targetPageId', 'targetPageRevision'],
  ),
  action(
    'transform',
    {
      elementId: text,
      bounds: { type: 'array', minItems: 4, maxItems: 4, items: number },
      rotation: number,
    },
    ['elementId'],
  ),
  action('align', {
    ...selection,
    alignment: { enum: ['left', 'center', 'right', 'top', 'middle', 'bottom'] },
    reference: { enum: ['selection', 'slide'] },
  }),
  action('distribute', { ...selection, axis: { enum: ['x', 'y'] } }),
  action('order', { ...selection, direction: { enum: ['forward', 'backward', 'front', 'back'] } }),
  action('text.format', {
    ...selection,
    command: {
      oneOf: [
        {
          type: 'object',
          properties: {
            type: { const: 'format-text' },
            format: { enum: ['bold', 'italic', 'underline'] },
          },
          required: ['type', 'format'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: { type: { const: 'font-size' }, delta: { enum: [-1, 1] } },
          required: ['type', 'delta'],
          additionalProperties: false,
        },
        {
          type: 'object',
          properties: {
            type: { const: 'text-color' },
            color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
          },
          required: ['type', 'color'],
          additionalProperties: false,
        },
      ],
    },
  }),
  action('text.patch', { elementId: text, set: fields }),
  action('table.resize', {
    elementId: text,
    dimension: { enum: ['row', 'column'] },
    index: { type: 'integer', minimum: 0 },
    operation: { enum: ['insert', 'remove'] },
  }),
  action('table.cell', { elementId: text, ...cell.properties, fields }),
  action('table.merge', { elementId: text, start: cell, end: cell }),
  action('table.split', { elementId: text, ...cell.properties }),
];

export const authoringPlanSchema = {
  type: 'object' as const,
  properties: {
    requestId: text,
    deckId: text,
    actor: text,
    pageId: text,
    pageRevision: text,
    action: { oneOf: authoringActionSchemas },
  },
  required: ['requestId', 'deckId', 'actor', 'pageId', 'pageRevision', 'action'],
  additionalProperties: false,
};

function invalid(message: string): never {
  throw new PptdError('INVALID_REQUEST', message);
}

const validatePlan = new AjvJsonSchemaValidator().getValidator<AuthoringPlanRequest>(
  authoringPlanSchema as JsonSchemaType,
);

/** Read-only, deterministic preparation. Call store.preview(transaction) before offering it for apply. */
export function planAuthoringAction(
  snapshot: DeckSnapshot,
  input: unknown,
): {
  transaction: TransactionRequest;
  selectedElementIds: string[];
} {
  assertJsonValue(input);
  const validated = validatePlan(input);
  if (!validated.valid) invalid(validated.errorMessage);
  const request = validated.data;
  if (request.deckId !== snapshot.deckId) invalid('The action belongs to another Project.');
  const page = snapshot.pages.find((item) => item.pageId === request.pageId);
  if (page?.state !== 'active')
    throw new PptdError('TARGET_NOT_FOUND', 'Use an active canonical Main page ID.');
  if (page.pageRevision !== request.pageRevision)
    throw new PptdError('REVISION_CONFLICT', 'The page changed before this action was planned.', {
      currentRevision: page.pageRevision,
    });
  const action = request.action;
  const elements = page.data.elements;
  const selectedIds = 'elementIds' in action ? action.elementIds : [action.elementId];
  const selected = selectedIds.map((id) => {
    const element = elements.find((item) => item.elementId === id);
    if (!element) throw new PptdError('TARGET_NOT_FOUND', `Object ${id} is unavailable.`);
    return element;
  });
  const rootSelected = rootSelectedElements(elements, selectedIds);
  const operations: PptdOperation[] = [];
  const expected = {
    pages: { [page.pageId]: page.pageRevision },
    metadata: snapshot.metadataRevision,
    manifest: snapshot.manifestRevision,
  };
  let selectedElementIds = [...selectedIds];
  let serial = 0;
  const nextId = () =>
    'agent-' +
    createHash('sha256')
      .update(JSON.stringify([request.deckId, request.pageId, request.requestId, serial++]))
      .digest('hex')
      .slice(0, 32);
  const patch = (elementId: string, set: Record<string, unknown>, pageId = page.pageId) => {
    operations.push({ op: 'element.patch', pageId, elementId, set });
  };
  const onlyType = (elementType: string): PptdElement => {
    const element = selected[0];
    if (element.elementType !== elementType)
      invalid(`This action requires a ${elementType} object.`);
    return element;
  };
  switch (action.kind) {
    case 'group': {
      const group = buildGroup(elements, selectedIds, action.groupId ?? nextId());
      operations.push({ op: 'element.add', pageId: page.pageId, element: group });
      selectedElementIds = [group.elementId];
      break;
    }
    case 'ungroup': {
      const groups = selected.filter((item) => item.elementType === 'group');
      if (groups.length !== selected.length) invalid('Choose group objects to ungroup.');
      const timeline = knownTimeline(page.data);
      const ids = new Set(selectedIds);
      if (timeline && timelineTargetIds(timeline).some((id) => ids.has(id)))
        invalid(
          'Remove animation targeting the group before ungrouping; member animation is retained.',
        );
      operations.push(...ungroupOperations(page.pageId, elements, selectedIds));
      selectedElementIds = [...new Set(groups.flatMap(groupChildren).filter((id) => !ids.has(id)))];
      break;
    }
    case 'remove':
      operations.push(
        ...selectionRemovalIds(elements, selectedIds).map((elementId) => ({
          op: 'element.remove' as const,
          pageId: page.pageId,
          elementId,
        })),
      );
      selectedElementIds = [];
      break;
    case 'duplicate':
    case 'copy': {
      const destination =
        action.kind === 'copy'
          ? snapshot.pages.find((item) => item.pageId === action.targetPageId)
          : page;
      if (destination?.state !== 'active')
        throw new PptdError('TARGET_NOT_FOUND', 'The destination Main page is unavailable.');
      if (action.kind === 'copy' && destination.pageRevision !== action.targetPageRevision)
        throw new PptdError('REVISION_CONFLICT', 'The destination page changed before planning.');
      if (action.kind === 'copy' && action.removeSource && destination.pageId === page.pageId)
        invalid('Move objects to a different page, or use transform on this page.');
      expected.pages[destination.pageId] = destination.pageRevision;
      const offset = action.offset ?? 20;
      const duplicated = duplicateElements(elements, selectedIds, nextId, offset);
      if (
        duplicated.copies.some((copy) =>
          destination.data.elements.some((item) => item.elementId === copy.elementId),
        )
      )
        invalid(
          'Generated object identity already exists in the destination. Use a new requestId.',
        );
      const sourceAnimation = knownTimeline(page.data);
      const targetAnimation = knownTimeline(destination.data);
      const timeline = copiedTimelineTracks(
        sourceAnimation,
        targetAnimation,
        duplicated.idMap,
        nextId,
        offset,
      );
      operations.push(
        ...duplicated.copies.map((element) => ({
          op: 'element.add' as const,
          pageId: destination.pageId,
          element,
        })),
      );
      if (timeline !== targetAnimation)
        operations.push({ op: 'page.timeline.set', pageId: destination.pageId, timeline });
      if (action.kind === 'copy' && action.removeSource)
        operations.push(
          ...selectionRemovalIds(elements, selectedIds).map((elementId) => ({
            op: 'element.remove' as const,
            pageId: page.pageId,
            elementId,
          })),
        );
      selectedElementIds = duplicated.selectedIds;
      break;
    }
    case 'transform':
      if (action.bounds === undefined && action.rotation === undefined)
        invalid('Specify bounds or rotation.');
      if (action.bounds && (action.bounds[2] <= 0 || action.bounds[3] <= 0))
        invalid('Object width and height must be positive.');
      patch(action.elementId, {
        ...(action.bounds ? { bounds: action.bounds } : {}),
        ...(action.rotation === undefined ? {} : { rotation: action.rotation }),
      });
      break;
    case 'align':
    case 'distribute': {
      if (action.kind === 'distribute' && rootSelected.length < 3)
        invalid('Distribution requires at least three independent objects.');
      const moved =
        action.kind === 'align'
          ? arrangeElementBounds(rootSelected, action.alignment, snapshot.size, action.reference)
          : distributeElementBounds(rootSelected, action.axis);
      for (const item of moved) patch(item.elementId, { bounds: item.bounds });
      break;
    }
    case 'order':
      operations.push({
        op: 'element.reorder',
        pageId: page.pageId,
        elementIds: reorderElementIds(elements, selectedIds, action.direction),
      });
      break;
    case 'text.format': {
      if (selected.some((element) => element.elementType !== 'text'))
        invalid('Text formatting requires text objects only.');
      const theme = isRecord(snapshot.manifest.theme) ? snapshot.manifest.theme : {};
      for (const item of textFormatPatches(elements, selectedIds, action.command, theme))
        patch(item.elementId, item.fields);
      break;
    }
    case 'text.patch':
      patch(action.elementId, textPropertyPatch(onlyType('text'), action.set));
      break;
    case 'table.resize':
      patch(action.elementId, {
        ...changeTableSize(onlyType('table'), action.dimension, action.index, action.operation),
      });
      break;
    case 'table.cell':
      patch(action.elementId, {
        ...editTableCell(onlyType('table'), action.row, action.column, action.fields),
      });
      break;
    case 'table.merge':
      patch(action.elementId, { ...mergeTableCells(onlyType('table'), action.start, action.end) });
      break;
    case 'table.split':
      patch(action.elementId, { ...splitTableCell(onlyType('table'), action.row, action.column) });
      break;
  }
  // Optional helper fields are omitted by JSON serialization, exactly as in Editor transport.
  const transaction = JSON.parse(
    JSON.stringify({
      requestId: request.requestId,
      deckId: snapshot.deckId,
      actor: request.actor,
      expected,
      operations,
    }),
  ) as TransactionRequest;
  return { transaction, selectedElementIds };
}
