import {
  type Bounds,
  type DeckSnapshot,
  type Diagnostic,
  type PageSnapshot,
  type PptdElement,
  PptdError,
  type ProjectMetadata,
  type Revision,
} from './types';

export const MAX_CUT_GROUPS = 40;

export const cutAnchorMessage = {
  range: 'Track {track} has a range endpoint outside this sequence. Choose the endpoint again.',
  pages: 'Track {track} has a selected page outside this sequence. Check its selected pages.',
  span: 'Track {track} has a span override outside this sequence. Check the span endpoints.',
  override: 'Track {track} has a page override outside this sequence. Check its page scope.',
} as const;
export type CutAnchorKind = keyof typeof cutAnchorMessage;

export type CutScope =
  | { kind: 'all' }
  | { kind: 'range'; from: string; to: string }
  | { kind: 'pages'; occurrenceIds: string[] };

export interface CutStyle {
  bounds?: Partial<Record<'x' | 'y' | 'width' | 'height', number>>;
  /** Native element properties. Nested object fields inherit independently. */
  properties?: Record<string, unknown>;
  hidden?: boolean;
}

export interface CutLayer {
  id: string;
  /** The existing PPTD layer, with bounds relative to the project canvas. */
  element: PptdElement & { bounds: Bounds };
  binding?: 'number' | 'fraction' | 'progress';
  hidden?: boolean;
}

export interface CutGroup {
  id: string;
  title: string;
  scope: CutScope;
  includeDividers?: boolean;
  layers: CutLayer[];
  spans?: { id: string; from: string; to: string; layers: Record<string, CutStyle> }[];
  overrides?: { occurrenceId: string; layers: Record<string, CutStyle> }[];
}

export interface CutSheet {
  schemaVersion: 1;
  /** Main Slides uses null; a saved Presentation contributes order and pinned appearances only. */
  sequenceId: string | null;
  groups: CutGroup[];
}

export interface CutReplaceOperation {
  op: 'cut.replace';
  sheet: CutSheet;
}

function invalid(path: string, detail: string): never {
  throw new PptdError('INVALID_REQUEST', `${path}: ${detail}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    invalid(path, 'expected an object.');
  return value as Record<string, unknown>;
}

function list(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) invalid(path, `expected at most ${max} items.`);
  return value;
}

function str(value: unknown, path: string, max: number, required = false): string {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    value.includes('\0') ||
    (required && !value.trim())
  )
    invalid(path, `expected ${required ? 'nonempty ' : ''}text of at most ${max} characters.`);
  return value;
}

function id(value: unknown, path: string, max = 128): string {
  const result = str(value, path, max, true);
  if (!/^[a-z0-9][a-z0-9._:-]*$/i.test(result)) invalid(path, 'unsupported ID.');
  return result;
}

function unique(value: string, used: Set<string>, path: string) {
  if (used.has(value)) invalid(path, `duplicate ID ${value}.`);
  used.add(value);
  return value;
}

function oneOf<T extends string>(value: unknown, choices: readonly T[], path: string): T {
  if (!choices.some((c) => c === value)) invalid(path, `expected ${choices.join(', ')}.`);
  return value as T;
}

function finite(value: unknown, lower: number, upper: number, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < lower || value > upper)
    invalid(path, `expected a number between ${lower} and ${upper}.`);
  return value;
}

const anchor = (value: unknown, path: string) => id(value, path, 512);

function parseRange(value: Record<string, unknown>, path: string) {
  return { from: anchor(value.from, `${path}.from`), to: anchor(value.to, `${path}.to`) };
}

function parseScope(value: unknown, path: string): CutScope {
  const raw = record(value, path);
  switch (raw.kind) {
    case 'all':
      return { kind: 'all' };
    case 'range':
      return { kind: 'range', ...parseRange(raw, path) };
    case 'pages': {
      const seen = new Set<string>();
      return {
        kind: 'pages',
        occurrenceIds: list(raw.occurrenceIds, path, 2000).map((v) =>
          unique(anchor(v, path), seen, path),
        ),
      };
    }
    default:
      return invalid(path, 'expected all, range, or pages.');
  }
}

function localSource(value: string, path: string): string {
  const normalized = value.replaceAll('\\', '/').replace(/^\.\//, '');
  const parts = normalized.split('/');
  if (
    !/^(?:media|assets)\//.test(normalized) ||
    normalized.length > 512 ||
    /[:?#[\]]/.test(normalized) ||
    Array.from(normalized).some((char) => char.charCodeAt(0) < 32) ||
    parts.some((part) => !part || part === '.' || part === '..')
  )
    invalid(path, 'choose a local asset from this project.');
  return normalized;
}

function nativeValues(
  value: unknown,
  path: string,
  depth = 0,
  key?: string,
  parent?: string,
): unknown {
  if (depth > 20) invalid(path, 'native layer properties are nested too deeply.');
  if (typeof value === 'string') {
    if (value.length > 40_000) invalid(path, 'a native property is too long.');
    return value && (key === 'src' || (key === 'url' && parent !== 'citation'))
      ? localSource(value, path)
      : value;
  }
  if (Array.isArray(value)) {
    if (value.length > 2000) invalid(path, 'a native property has too many entries.');
    return value.map((child) => nativeValues(child, path, depth + 1));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(record(value, path)).map(([field, child]) => {
        if (['__proto__', 'constructor', 'prototype'].includes(field))
          invalid(path, 'invalid native property key.');
        return [field, nativeValues(child, path, depth + 1, field, key)];
      }),
    );
  }
  if (
    value === null ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
    return value;
  return invalid(path, 'expected a finite native value.');
}

function bounds(value: unknown, path: string): Bounds {
  const b = list(value, path, 4);
  if (b.length !== 4) invalid(path, 'expected [left, top, width, height].');
  return [
    finite(b[0], -1, 1, path),
    finite(b[1], -1, 1, path),
    finite(b[2], 0.001, 2, path),
    finite(b[3], 0.001, 2, path),
  ];
}

function style(value: Record<string, unknown>, path: string): CutStyle {
  const result: CutStyle = {};
  if (value.bounds !== undefined) {
    const input = record(value.bounds, `${path}.bounds`);
    const size = {} as NonNullable<CutStyle['bounds']>;
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      if (input[key] === undefined) continue;
      const position = key === 'x' || key === 'y';
      size[key] = finite(
        input[key],
        position ? -1 : 0.001,
        position ? 1 : 2,
        `${path}.bounds.${key}`,
      );
    }
    result.bounds = size;
  }
  if (value.properties !== undefined) {
    const properties = record(nativeValues(value.properties, path), path);
    for (const key of ['elementId', 'elementType', 'bounds', 'children', 'animations']) {
      if (Object.hasOwn(properties, key)) invalid(path, `cannot override ${key}.`);
    }
    result.properties = properties;
  }
  if (value.hidden !== undefined) {
    if (typeof value.hidden !== 'boolean') invalid(path, 'hidden must be true or false.');
    result.hidden = value.hidden;
  }
  return result;
}

export function validateCutSheet(value: unknown): CutSheet {
  const raw = record(value, 'cut');
  if (raw.schemaVersion !== 1) invalid('cut.schemaVersion', 'expected 1.');
  const usedGroups = new Set<string>();
  return {
    schemaVersion: 1,
    sequenceId: raw.sequenceId === null ? null : id(raw.sequenceId, 'cut.sequenceId'),
    groups: list(raw.groups, 'cut.groups', MAX_CUT_GROUPS).map((group, index) => {
      const path = `cut.groups[${index}]`;
      const item = record(group, path);
      const layerIds = new Set<string>();
      const layers = list(item.layers, `${path}.layers`, 24).map((value): CutLayer => {
        const raw = record(value, `${path}.layers`);
        const element = record(nativeValues(raw.element, path), path);
        const elementType = id(element.elementType, path);
        if (
          elementType === 'group' ||
          Object.hasOwn(element, 'children') ||
          Object.hasOwn(element, 'animations')
        )
          invalid(
            path,
            'add native child layers to the track group, not a page-specific group or animation.',
          );
        const layerId = unique(id(raw.id, path), layerIds, path);
        if (raw.hidden !== undefined && typeof raw.hidden !== 'boolean')
          invalid(path, 'hidden must be true or false.');
        const binding =
          raw.binding === undefined
            ? undefined
            : oneOf(raw.binding, ['number', 'fraction', 'progress'], path);
        if (binding && elementType !== (binding === 'progress' ? 'shape' : 'text'))
          invalid(path, 'numbering needs native text or a progress shape.');
        return {
          id: layerId,
          element: {
            ...element,
            elementId: id(element.elementId, path),
            elementType,
            bounds: bounds(element.bounds, path),
          },
          ...(binding ? { binding } : {}),
          ...(raw.hidden === undefined ? {} : { hidden: raw.hidden }),
        };
      });
      if (!layers.length) invalid(path, 'a group needs at least one layer.');
      const spanIds = new Set<string>();
      const occurrences = new Set<string>();
      if (item.includeDividers !== undefined && typeof item.includeDividers !== 'boolean')
        invalid(path, 'includeDividers must be true or false.');
      const parseLayers = (value: unknown) =>
        Object.fromEntries(
          Object.entries(record(value, path)).map(([layerId, values]) => {
            if (!layerIds.has(layerId)) invalid(path, `unknown layer ${layerId}.`);
            return [layerId, style(record(values, path), path)];
          }),
        );
      return {
        id: unique(id(item.id, path), usedGroups, path),
        title: str(item.title, `${path}.title`, 160, true),
        scope: parseScope(item.scope, `${path}.scope`),
        ...(item.includeDividers === undefined ? {} : { includeDividers: item.includeDividers }),
        layers,
        ...(item.spans !== undefined
          ? {
              spans: list(item.spans, `${path}.spans`, 100)
                .map((value) => {
                  const raw = record(value, path);
                  return {
                    id: unique(id(raw.id, path), spanIds, path),
                    ...parseRange(raw, path),
                    layers: parseLayers(raw.layers),
                  };
                })
                .filter((span) => Object.keys(span.layers).length > 0),
            }
          : {}),
        ...(item.overrides !== undefined
          ? {
              overrides: list(item.overrides, `${path}.overrides`, 2000).map((value) => {
                const raw = record(value, path);
                return {
                  occurrenceId: unique(anchor(raw.occurrenceId, path), occurrences, path),
                  layers: parseLayers(raw.layers),
                };
              }),
            }
          : {}),
      };
    }),
  };
}

export function readCutSheets(
  metadata: Pick<ProjectMetadata, 'cutSheets' | 'project'>,
): CutSheet[] {
  if (metadata.cutSheets === undefined) return [];
  try {
    const sheets = list(metadata.cutSheets, 'cutSheets', 160).map(validateCutSheet);
    const presentations = Array.isArray(metadata.project?.presentations)
      ? new Set(metadata.project.presentations.map((presentation) => presentation.id))
      : undefined;
    const active = sheets.filter(
      (sheet) => sheet.sequenceId === null || !presentations || presentations.has(sheet.sequenceId),
    ).length;
    if (active > 80 || sheets.length - active > 80)
      invalid('cutSheets', 'expected at most 80 active and 80 retained orphan sheets.');
    if (new Set(sheets.map((sheet) => sheet.sequenceId)).size !== sheets.length)
      invalid('cutSheets', 'one cut sheet per sequence.');
    return sheets;
  } catch (error) {
    throw new PptdError(
      'INVALID_DOCUMENT',
      error instanceof Error ? error.message : 'Invalid cut sheets.',
    );
  }
}

export function cutSheetFor(metadata: ProjectMetadata, sequenceId: string | null) {
  // The project metadata was already validated at deserialization.
  return metadata.cutSheets?.find((sheet) => sheet.sequenceId === sequenceId);
}

export function cutSources(metadata: ProjectMetadata): Set<string> {
  const refs = new Set<string>();
  for (const sheet of metadata.cutSheets ?? [])
    for (const group of sheet.groups) cutGroupSources(group, refs);
  return refs;
}

export function cutGroupSources(group: CutGroup, refs = new Set<string>()): Set<string> {
  for (const layer of group.layers) sourcesIn(layer.element, refs);
  for (const entry of [...(group.spans ?? []), ...(group.overrides ?? [])])
    for (const style of Object.values(entry.layers)) sourcesIn(style.properties, refs);
  return refs;
}

function sourcesIn(value: unknown, refs: Set<string>) {
  if (Array.isArray(value)) {
    for (const child of value) sourcesIn(child, refs);
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (key === 'citation') continue;
      if ((key === 'src' || key === 'url') && typeof child === 'string' && child) refs.add(child);
      else sourcesIn(child, refs);
    }
  }
}

export function cutAnchors(sheet: CutSheet): Set<string> {
  const refs = new Set<string>();
  for (const { scope, spans, overrides } of sheet.groups) {
    if (scope.kind === 'pages') for (const id of scope.occurrenceIds) refs.add(id);
    if (scope.kind === 'range') {
      refs.add(scope.from);
      refs.add(scope.to);
    }
    for (const span of spans ?? []) {
      refs.add(span.from);
      refs.add(span.to);
    }
    for (const item of overrides ?? []) refs.add(item.occurrenceId);
  }
  return refs;
}

export function cutOccurrenceId(page: Pick<PageSnapshot, 'occurrenceId' | 'pageId'>): string {
  return page.occurrenceId ?? `main:${page.pageId}`;
}

export function cutElementId(groupId: string, layerId: string, used: ReadonlySet<string>) {
  let key = `hd-cut:${groupId.length}:${groupId}:${layerId}`;
  while (used.has(key)) key += ':';
  return key;
}

export function resolveCutRange(from: string, to: string, positions: ReadonlyMap<string, number>) {
  const a = positions.get(from);
  const b = positions.get(to);
  return a === undefined || b === undefined
    ? undefined
    : ([Math.min(a, b), Math.max(a, b)] as const);
}

export function cutScopeIncludes(
  scope: CutScope,
  occurrence: string,
  positions: ReadonlyMap<string, number>,
) {
  if (scope.kind === 'all') return true;
  if (scope.kind === 'pages') return scope.occurrenceIds.includes(occurrence);
  const range = resolveCutRange(scope.from, scope.to, positions);
  const index = positions.get(occurrence);
  return range !== undefined && index !== undefined && index >= range[0] && index <= range[1];
}

export function cutGroupIncludes(
  group: CutGroup,
  page: PageSnapshot,
  positions: ReadonlyMap<string, number>,
) {
  return (
    (group.includeDividers || group.scope.kind === 'pages' || page.data.pageType !== 'section') &&
    cutScopeIncludes(group.scope, cutOccurrenceId(page), positions)
  );
}

export function mergeCutProperties(
  base: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> {
  const effective = { ...base };
  for (const [key, value] of Object.entries(next)) {
    const before = Object.hasOwn(effective, key) ? effective[key] : undefined;
    const merged =
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      before &&
      typeof before === 'object' &&
      !Array.isArray(before)
        ? mergeCutProperties(before as Record<string, unknown>, value as Record<string, unknown>)
        : value;
    Object.defineProperty(effective, key, {
      value: merged,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return effective;
}

export function resolveCutLayer(layer: CutLayer, changes: (CutStyle | undefined)[]) {
  let { bounds } = layer.element;
  let source: Record<string, unknown> = layer.element;
  let hidden = layer.hidden ?? false;
  for (const change of changes) {
    if (!change) continue;
    if (change.bounds)
      bounds = [
        change.bounds.x ?? bounds[0],
        change.bounds.y ?? bounds[1],
        change.bounds.width ?? bounds[2],
        change.bounds.height ?? bounds[3],
      ];
    if (change.properties) source = mergeCutProperties(source, change.properties);
    hidden = change.hidden ?? hidden;
  }
  return { source, bounds, hidden };
}

function projectedElement(
  id: string,
  layer: CutLayer,
  changes: (CutStyle | undefined)[],
  size: DeckSnapshot['size'],
  position: number,
  total: number,
): PptdElement | undefined {
  const { source, bounds, hidden } = resolveCutLayer(layer, changes);
  if (hidden) return undefined;
  const [left, top, width, height] = bounds;
  const projected: PptdElement = {
    ...source,
    elementId: id,
    elementType: layer.element.elementType,
    bounds: [
      left * size[0],
      top * size[1],
      width * size[0] * (layer.binding === 'progress' ? position / total : 1),
      height * size[1],
    ],
  };
  if (layer.binding === 'number' || layer.binding === 'fraction') {
    const content =
      source.content && typeof source.content === 'object'
        ? (source.content as Record<string, unknown>)
        : {};
    projected.content = {
      ...content,
      text: layer.binding === 'fraction' ? `${position} / ${total}` : String(position),
    };
  }
  return projected;
}

/** Adds view-only foreground without mutating authored pages, revisions, notes, or pinned history. */
export function composeCut(
  source: DeckSnapshot,
  sheet = cutSheetFor(source.metadata, source.presentationId ?? null),
  options: {
    includeHidden?: boolean;
    revision?: (value: unknown) => Revision;
    onlyOccurrences?: ReadonlySet<string>;
  } = {},
): DeckSnapshot {
  if (!sheet?.groups.length || sheet.sequenceId !== (source.presentationId ?? null)) return source;
  const occurrences = source.pages.map(cutOccurrenceId);
  const positions = new Map(occurrences.map((id, index) => [id, index]));
  const seatCount = source.pages.reduce(
    (n, page) => n + (options.includeHidden || !page.metadata.hidden ? 1 : 0),
    0,
  );
  const diagnostics: Diagnostic[] = [];
  const missing = (track: string, kind: CutAnchorKind) =>
    diagnostics.push({
      code: 'CUT_ANCHOR_MISSING',
      severity: 'warning',
      message: cutAnchorMessage[kind].replace('{track}', () => track),
      cutAnchor: { track, kind },
    });
  const groups = sheet.groups.map((group) => {
    let scope: (id: string, index: number) => boolean = () => true;
    switch (group.scope.kind) {
      case 'range': {
        const range = resolveCutRange(group.scope.from, group.scope.to, positions);
        if (!range) missing(group.title, 'range');
        scope = (_, index) => !!range && index >= range[0] && index <= range[1];
        break;
      }
      case 'pages': {
        const selected = new Set(group.scope.occurrenceIds);
        if (group.scope.occurrenceIds.some((id) => !positions.has(id)))
          missing(group.title, 'pages');
        scope = (id) => selected.has(id);
        break;
      }
    }
    const spans = (group.spans ?? []).flatMap((span) => {
      const range = resolveCutRange(span.from, span.to, positions);
      if (!range) {
        missing(group.title, 'span');
        return [];
      }
      return [{ range, layers: span.layers }];
    });
    const overrides = new Map(
      (group.overrides ?? []).map((entry) => [entry.occurrenceId, entry.layers]),
    );
    if ([...overrides.keys()].some((id) => !positions.has(id))) missing(group.title, 'override');
    return { group, scope, spans, overrides };
  });
  let position = 0;
  const pages = source.pages.map((page, index) => {
    if (!options.includeHidden && page.metadata.hidden) return page;
    position++;
    const id = occurrences[index];
    if (options.onlyOccurrences && !options.onlyOccurrences.has(id)) return page;
    const used = new Set(page.data.elements.map((element) => element.elementId));
    const elements = groups.flatMap(({ group, scope, spans, overrides }) => {
      if (
        !scope(id, index) ||
        (!group.includeDividers && group.scope.kind !== 'pages' && page.data.pageType === 'section')
      )
        return [];
      const active = spans.filter(({ range }) => index >= range[0] && index <= range[1]);
      const local = overrides.get(id);
      return group.layers.flatMap((layer) => {
        const changes = [...active.map(({ layers }) => layers[layer.id]), local?.[layer.id]];
        const key = cutElementId(group.id, layer.id, used);
        const element = projectedElement(key, layer, changes, source.size, position, seatCount);
        if (!element) return [];
        used.add(key);
        return [element];
      });
    });
    if (!elements.length) return page;
    const refs = new Set<string>();
    sourcesIn(elements, refs);
    const cutAssets = Object.fromEntries(
      [...refs].flatMap((ref) =>
        Object.hasOwn(source.cutAssetRevisions ?? {}, ref)
          ? [[ref, source.cutAssetRevisions?.[ref] ?? null]]
          : [],
      ),
    );
    return {
      ...page,
      assetRevisions: { ...page.assetRevisions, ...cutAssets },
      renderRevision: options.revision
        ? options.revision([page.renderRevision, elements, cutAssets])
        : page.renderRevision,
      data: { ...page.data, elements: [...page.data.elements, ...elements] },
    };
  });
  return { ...source, pages, diagnostics: [...source.diagnostics, ...diagnostics] };
}
