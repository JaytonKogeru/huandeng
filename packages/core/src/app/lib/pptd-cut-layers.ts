import {
  type CutGroup,
  type CutLayer,
  type CutStyle,
  mergeCutProperties,
  resolveCutLayer,
  resolveCutRange,
} from '../../pptd/cut-sheet';
import type { PageSize, PptdElement } from '../../pptd/types';

export type CutEditScope = 'shared' | 'span' | 'page';
export type CutSpanTarget = { id?: string; from: string; to: string };
export const cutBoundKeys = ['x', 'y', 'width', 'height'] as const;

export function nativeCutLayer(element: PptdElement, size: PageSize): CutLayer | null {
  if (!element.bounds || element.elementType === 'group' || element.children) return null;
  const [x, y, w, h] = element.bounds;
  if (w <= 0 || h <= 0) return null;
  const copy = structuredClone(element);
  delete copy.animations;
  const id = crypto.randomUUID();
  return {
    id,
    element: {
      ...copy,
      elementId: id,
      bounds: [x / size[0], y / size[1], w / size[0], h / size[1]],
    },
  };
}

export function cutAssetLayer(
  asset: { path: string; name: string; width: number; height: number },
  size: PageSize,
): CutLayer {
  const height = Math.max(
    0.001,
    Math.min(0.23, (((0.26 * size[0]) / size[1]) * asset.height) / asset.width),
  );
  const width = Math.max(
    0.001,
    Math.min(0.26, (((0.23 * size[1]) / size[0]) * asset.width) / asset.height),
  );
  const id = crypto.randomUUID();
  return {
    id,
    element: {
      elementId: id,
      elementType: 'image',
      src: asset.path,
      sourceName: asset.name,
      bounds: [0.94 - width, 0.08, width, height],
      fit: { mode: 'contain' },
    },
  };
}

export function cutPreset(
  preset: 'label' | 'number' | 'progress' | 'shape',
  size: PageSize,
  label: string,
): CutLayer {
  const id = crypto.randomUUID();
  const shape = preset === 'progress' || preset === 'shape';
  const element: CutLayer['element'] = shape
    ? {
        elementId: id,
        elementType: 'shape',
        shapeName: preset === 'shape' ? 'ellipse' : 'rect',
        bounds: preset === 'shape' ? [0.907, 0.88, 0.064, 0.09] : [0.04, 0.965, 0.92, 0.012],
        fill: { type: 'solid', color: '#397bb7' },
      }
    : {
        elementId: id,
        elementType: 'text',
        bounds: preset === 'number' ? [0.9, 0.88, 0.075, 0.09] : [0.035, 0.045, 0.29, 0.075],
        content: {
          text: preset === 'label' ? label : '1',
          fontSize: Math.max(12, size[1] * 0.043),
          color: '#243b58',
          align: preset === 'label' ? ['left', 'middle'] : ['center', 'middle'],
        },
      };
  return {
    id,
    element,
    ...(preset === 'number' ? { binding: 'fraction' as const } : {}),
    ...(preset === 'progress' ? { binding: 'progress' as const } : {}),
  };
}

function cutSpansAt(group: CutGroup, occurrence: string, positions: ReadonlyMap<string, number>) {
  const index = positions.get(occurrence);
  if (index === undefined) return [];
  return (
    group.spans?.filter((span) => {
      const range = resolveCutRange(span.from, span.to, positions);
      return Object.keys(span.layers).length > 0 && range && index >= range[0] && index <= range[1];
    }) ?? []
  );
}

export function cutLayerEdit(
  group: CutGroup,
  layer: CutLayer,
  mode: CutEditScope,
  occurrence: string,
  positions: ReadonlyMap<string, number>,
) {
  const spans = cutSpansAt(group, occurrence, positions);
  const span = spans.at(-1);
  const spanStyles = spans.map((item) => item.layers[layer.id]);
  const local = group.overrides?.find((item) => item.occurrenceId === occurrence)?.layers[layer.id];
  const setsPosition = (style?: CutStyle) =>
    style?.bounds?.x !== undefined || style?.bounds?.y !== undefined;
  // An explicit override owns the position even when its value matches the inherited coordinate.
  const positionOverride: Exclude<CutEditScope, 'shared'> | undefined =
    mode !== 'page' && setsPosition(local)
      ? 'page'
      : mode === 'shared' && spanStyles.some(setsPosition)
        ? 'span'
        : undefined;
  return {
    span,
    effective: resolveCutLayer(
      layer,
      mode === 'shared' ? [] : mode === 'span' ? spanStyles : [...spanStyles, local],
    ),
    canReset: mode === 'page' ? !!local : mode === 'span' && !!span?.layers[layer.id],
    positionOverride,
  };
}

export type CutLayerEdit = ReturnType<typeof cutLayerEdit>;

function mergeStyle(base: CutStyle | undefined, change: CutStyle): CutStyle {
  return {
    ...base,
    ...change,
    ...(change.bounds ? { bounds: { ...base?.bounds, ...change.bounds } } : {}),
    ...(change.properties
      ? { properties: mergeCutProperties(base?.properties ?? {}, change.properties) }
      : {}),
  };
}

export function patchCutLayer(
  group: CutGroup,
  layerId: string,
  scope: CutEditScope,
  occurrence: string,
  positions: ReadonlyMap<string, number>,
  change: CutStyle,
  targetSpan?: CutSpanTarget,
): CutGroup {
  if (scope === 'shared') {
    return {
      ...group,
      layers: group.layers.map((layer) => {
        if (layer.id !== layerId) return layer;
        const bounds = [...layer.element.bounds] as CutLayer['element']['bounds'];
        for (const [i, key] of cutBoundKeys.entries())
          bounds[i] = change.bounds?.[key] ?? bounds[i];
        return {
          ...layer,
          ...(change.hidden === undefined ? {} : { hidden: change.hidden }),
          element: {
            ...layer.element,
            ...mergeCutProperties(layer.element, change.properties ?? {}),
            bounds,
          },
        };
      }),
    };
  }
  if (scope === 'page') {
    const overrides = [...(group.overrides ?? [])];
    const index = overrides.findIndex((entry) => entry.occurrenceId === occurrence);
    const layers = overrides[index]?.layers ?? {};
    const entry = {
      occurrenceId: occurrence,
      layers: { ...layers, [layerId]: mergeStyle(layers[layerId], change) },
    };
    if (index < 0) overrides.push(entry);
    else overrides[index] = entry;
    return { ...group, overrides };
  }
  const spans = (group.spans ?? []).filter((span) => Object.keys(span.layers).length > 0);
  const old = targetSpan
    ? spans.find((span) => span.id === targetSpan.id)
    : cutSpansAt(group, occurrence, positions).at(-1);
  const start = group.scope.kind === 'range' ? group.scope.from : occurrence;
  const next: NonNullable<CutGroup['spans']>[number] = {
    id: targetSpan?.id ?? crypto.randomUUID(),
    from: start,
    to: group.scope.kind === 'range' ? group.scope.to : occurrence,
    layers: {},
  };
  const current = old ?? next;
  const entry = {
    ...current,
    ...(targetSpan ? { from: targetSpan.from, to: targetSpan.to } : {}),
    layers: { ...current.layers, [layerId]: mergeStyle(current.layers[layerId], change) },
  };
  if (old) spans[spans.indexOf(old)] = entry;
  else spans.push(entry);
  return { ...group, spans };
}

export function clearCutLayerOverride(
  group: CutGroup,
  layerId: string,
  scope: Exclude<CutEditScope, 'shared'>,
  occurrence: string,
  positions: ReadonlyMap<string, number>,
): CutGroup {
  const without = (record: Record<string, CutStyle>) =>
    Object.fromEntries(Object.entries(record).filter(([id]) => id !== layerId));
  if (scope === 'page')
    return {
      ...group,
      overrides:
        group.overrides
          ?.map((entry) =>
            entry.occurrenceId === occurrence ? { ...entry, layers: without(entry.layers) } : entry,
          )
          .filter((entry) => Object.keys(entry.layers).length) ?? [],
    };
  const span = cutSpansAt(group, occurrence, positions).at(-1);
  return {
    ...group,
    spans:
      group.spans
        ?.map((entry) => (entry === span ? { ...entry, layers: without(entry.layers) } : entry))
        .filter((entry) => Object.keys(entry.layers).length) ?? [],
  };
}
