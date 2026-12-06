import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { useHuandengLocale } from '@/lib/huandeng-locale';
import {
  type CutEditScope,
  type CutLayerEdit,
  type CutSpanTarget,
  clearCutLayerOverride,
  cutBoundKeys,
  patchCutLayer,
} from '@/lib/pptd-cut-layers';
import type { CutGroup, CutLayer, CutStyle } from '../../../pptd/cut-sheet';
import type { PageSnapshot } from '../../../pptd/types';
import { CutOccurrenceSelect } from './cut-occurrence-select';

const input =
  'h-7 w-full min-w-0 rounded-md border border-border bg-background px-2 text-xs focus-visible:outline focus-visible:outline-ring';
const areaClass = 'min-w-0 space-y-1 text-[11px] text-muted-foreground';
const names = { x: 'Left', y: 'Top', width: 'Width', height: 'Height' };

function nativeProps(source: Record<string, unknown>, name: string) {
  const raw = source[name];
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function CutColorInput({
  label,
  color,
  onPick,
}: {
  label: string;
  color: string;
  onPick: (color: string) => Promise<boolean>;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const field = input.current;
    if (!field) return;
    // The native picker emits change when the choice is made; blur is not part of that action.
    const commit = () => {
      if (field.value === color) return;
      void onPick(field.value).then((saved) => {
        if (!saved) field.value = color;
      });
    };
    field.addEventListener('change', commit);
    return () => field.removeEventListener('change', commit);
  }, [color, onPick]);
  useEffect(() => {
    if (input.current && input.current.value !== color) input.current.value = color;
  }, [color]);
  return (
    <input
      ref={input}
      type="color"
      data-hd-cut-color
      aria-label={label}
      defaultValue={color}
      className="h-7 w-12 bg-transparent"
    />
  );
}

export function cutLayerLabel(layer: CutLayer, fallback: string) {
  if (typeof layer.element.sourceName === 'string') return layer.element.sourceName;
  if (layer.binding) return fallback;
  const content = layer.element.content?.text;
  return typeof content === 'string' && content.trim() ? content : fallback;
}

export function CutLayerEditor({
  group,
  layer,
  pages,
  positions,
  occurrence,
  mode,
  edit,
  spanTarget,
  onSpanTarget,
  busy,
  readonly,
  changeMode,
  selectLayer,
  onSave,
  addLayer,
  replaceAsset,
  close,
}: {
  group: CutGroup;
  layer: CutLayer;
  pages: PageSnapshot[];
  positions: ReadonlyMap<string, number>;
  occurrence: string;
  mode: CutEditScope;
  edit: CutLayerEdit;
  spanTarget?: CutSpanTarget;
  onSpanTarget: (target: CutSpanTarget) => void;
  busy: boolean;
  readonly: boolean;
  changeMode: (mode: CutEditScope) => void;
  selectLayer: (id: string) => void;
  onSave: (group: CutGroup | null) => Promise<boolean>;
  addLayer: () => void;
  replaceAsset: () => void;
  close: () => void;
}) {
  const { t } = useHuandengLocale();
  const { span, effective, canReset, positionOverride } = edit;
  const patch = (change: CutStyle) =>
    onSave(patchCutLayer(group, layer.id, mode, occurrence, positions, change, spanTarget));
  const kindLabel = (item: CutLayer) =>
    t(
      item.binding === 'progress'
        ? 'Progress'
        : item.binding
          ? 'Page number'
          : item.element.elementType === 'text'
            ? 'Label'
            : item.element.elementType === 'shape'
              ? 'Shape'
              : 'Asset layer',
    );
  const commitInput = (
    value: string,
    current: string,
    change: (value: string) => void,
    maxLength = 160,
  ) => (
    <input
      aria-label={value}
      className={input}
      key={current}
      defaultValue={current}
      maxLength={maxLength}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape') {
          event.stopPropagation();
          event.currentTarget.value = current;
          event.currentTarget.blur();
        }
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
      onBlur={(event) => {
        if (event.currentTarget.value !== current) change(event.currentTarget.value);
      }}
    />
  );
  const updateSpan = (key: 'from' | 'to', value: string) => {
    const initial =
      group.scope.kind === 'range' ? group.scope : { from: occurrence, to: occurrence };
    const selectedSpan = group.spans?.find((entry) => entry.id === spanTarget?.id) ?? span;
    const target: CutSpanTarget = {
      id: spanTarget?.id ?? selectedSpan?.id ?? crypto.randomUUID(),
      from: spanTarget?.from ?? selectedSpan?.from ?? initial.from,
      to: spanTarget?.to ?? selectedSpan?.to ?? initial.to,
      [key]: value,
    };
    onSpanTarget(target);
    if (selectedSpan)
      void onSave({
        ...group,
        spans: (group.spans ?? [])
          .filter((entry) => Object.keys(entry.layers).length > 0)
          .map((entry) => (entry.id === selectedSpan.id ? { ...entry, ...target } : entry)),
      });
  };
  const shift = (delta: number) => {
    const index = group.layers.indexOf(layer);
    if (index + delta < 0 || index + delta >= group.layers.length) return;
    const next = [...group.layers];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    onSave({ ...group, layers: next });
  };
  const remove = async () => {
    const reset = <T extends { layers: Record<string, CutStyle> }>(entry: T): T => ({
      ...entry,
      layers: Object.fromEntries(Object.entries(entry.layers).filter(([id]) => id !== layer.id)),
    });
    const layers = group.layers.filter((item) => item !== layer);
    if (!layers.length) {
      await onSave(null);
      return;
    }
    if (
      await onSave({
        ...group,
        layers,
        spans: group.spans?.map(reset).filter((entry) => Object.keys(entry.layers).length) ?? [],
        overrides:
          group.overrides?.map(reset).filter((entry) => Object.keys(entry.layers).length) ?? [],
      })
    )
      selectLayer(layers[0].id);
  };
  const content = nativeProps(effective.source, 'content');
  const fill = nativeProps(effective.source, 'fill');
  const color = layer.element.elementType === 'text' ? content.color : fill.color;
  return (
    <aside
      data-hd-cut-inspector
      data-hd-focus-region="cut-inspector"
      tabIndex={-1}
      className="flex w-60 shrink-0 flex-col border-l border-border bg-background 2xl:w-72"
      aria-label={t('Track settings')}
    >
      <header className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
        <Layers className="size-3.5 text-muted-foreground" />
        <h3 className="min-w-0 flex-1 truncate text-xs font-semibold">{group.title}</h3>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t('Close track settings')}
          onClick={close}
        >
          <X />
        </Button>
      </header>
      <fieldset
        disabled={busy || readonly}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 [scrollbar-width:thin]"
      >
        <div className={areaClass}>
          {t('Track name')}
          {commitInput(t('Track name'), group.title, (value) =>
            onSave({ ...group, title: value.trim() || group.title }),
          )}
        </div>
        <div className="space-y-1.5 border-t pt-2">
          <div className="flex items-center justify-between text-xs font-medium">
            {t('Layers')}
            <Button variant="ghost" size="icon-xs" aria-label={t('Add layer')} onClick={addLayer}>
              <Plus />
            </Button>
          </div>
          {group.layers.map((item) => (
            <Button
              key={item.id}
              size="xs"
              className="w-full justify-start overflow-hidden"
              variant={item.id === layer.id ? 'secondary' : 'ghost'}
              aria-pressed={item.id === layer.id}
              data-hd-cut-layer={item.id}
              title={cutLayerLabel(item, kindLabel(item))}
              onClick={() => selectLayer(item.id)}
            >
              <span className="truncate">{cutLayerLabel(item, kindLabel(item))}</span>
            </Button>
          ))}
        </div>
        <div className="space-y-2 border-t pt-2">
          <fieldset
            className="flex rounded-md bg-muted/60 p-0.5"
            aria-label={t('Edit layer scope')}
          >
            {(['shared', 'span', 'page'] as const).map((scope) => (
              <Button
                key={scope}
                size="xs"
                variant={mode === scope ? 'secondary' : 'ghost'}
                className="flex-1 px-1"
                data-hd-cut-edit-scope={scope}
                aria-pressed={mode === scope}
                onClick={() => changeMode(scope)}
              >
                {t(scope === 'shared' ? 'Shared' : scope === 'span' ? 'This span' : 'This page')}
              </Button>
            ))}
          </fieldset>
          {positionOverride && (
            <div
              data-hd-cut-position-override
              className="m-0 rounded-md bg-muted/60 px-2 py-1.5 text-[11px] text-foreground"
            >
              <p>
                {t(
                  'The slide shows “{scope}”. Move the dashed frame to edit the selected position.',
                  {
                    scope: t(positionOverride === 'page' ? 'This page' : 'This span'),
                  },
                )}
              </p>
              <Button
                size="xs"
                variant="ghost"
                className="-ml-1 mt-0.5 h-5 px-1 text-[11px] text-brand"
                onClick={() => changeMode(positionOverride)}
              >
                {t('Switch to {scope}', {
                  scope: t(positionOverride === 'page' ? 'This page' : 'This span'),
                })}
              </Button>
            </div>
          )}
          {mode === 'span' && (
            <div className="grid grid-cols-2 gap-1.5">
              <div className={areaClass}>
                {t('Adjustment first page')}
                <CutOccurrenceSelect
                  name={t('Adjustment first page')}
                  value={
                    spanTarget?.from ??
                    span?.from ??
                    (group.scope.kind === 'range' ? group.scope.from : occurrence)
                  }
                  pages={pages}
                  onChange={(value) => updateSpan('from', value)}
                  className={input}
                />
              </div>
              <div className={areaClass}>
                {t('Adjustment last page')}
                <CutOccurrenceSelect
                  name={t('Adjustment last page')}
                  value={
                    spanTarget?.to ??
                    span?.to ??
                    (group.scope.kind === 'range' ? group.scope.to : occurrence)
                  }
                  pages={pages}
                  onChange={(value) => updateSpan('to', value)}
                  className={input}
                />
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            {cutBoundKeys.map((key, index) => {
              const value = Math.round(effective.bounds[index] * 1000) / 10;
              return (
                <label key={key} className={areaClass}>
                  {t(names[key])} %
                  <input
                    type="number"
                    aria-label={t(names[key])}
                    data-hd-cut-geometry={key}
                    key={`${occurrence}:${mode}:${value}`}
                    min={index < 2 ? -100 : 0.1}
                    max={index < 2 ? 100 : 200}
                    step="0.1"
                    defaultValue={value}
                    className={input}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.currentTarget.blur();
                    }}
                    onBlur={(event) => {
                      const amount = event.currentTarget.valueAsNumber;
                      if (!event.currentTarget.validity.valid || !Number.isFinite(amount)) {
                        event.currentTarget.value = String(value);
                        return;
                      }
                      if (amount !== value) patch({ bounds: { [key]: amount / 100 } });
                    }}
                  />
                </label>
              );
            })}
          </div>
          {layer.element.elementType === 'text' && !layer.binding && (
            <div className={areaClass}>
              {t('Label')}
              {commitInput(
                t('Label'),
                typeof content.text === 'string' ? content.text : '',
                (text) => patch({ properties: { content: { text } } }),
                4000,
              )}
            </div>
          )}
          {layer.element.elementType === 'shape' && !layer.binding && (
            <label className={areaClass}>
              {t('Shape')}
              <select
                className={input}
                aria-label={t('Shape')}
                value={effective.source.shapeName === 'ellipse' ? 'ellipse' : 'rect'}
                onChange={(event) => patch({ properties: { shapeName: event.target.value } })}
              >
                <option value="ellipse">{t('Ellipse')}</option>
                <option value="rect">{t('Rectangle')}</option>
              </select>
            </label>
          )}
          {(layer.element.elementType === 'text' || layer.element.elementType === 'shape') && (
            <div className="flex items-center justify-between text-xs">
              <span>{t('Color')}</span>
              <CutColorInput
                label={t('Color')}
                color={
                  typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : '#243b58'
                }
                onPick={(value) =>
                  patch({
                    properties:
                      layer.element.elementType === 'text'
                        ? { content: { color: value } }
                        : { fill: { type: 'solid', color: value } },
                  })
                }
              />
            </div>
          )}
          {layer.element.elementType === 'image' && (
            <Button size="xs" variant="outline" onClick={replaceAsset}>
              {t('Replace asset')}
            </Button>
          )}
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="xs" onClick={() => patch({ hidden: !effective.hidden })}>
              {effective.hidden ? <Eye /> : <EyeOff />}
              {t(effective.hidden ? 'Show layer' : 'Hide layer')}
            </Button>
            {canReset && mode !== 'shared' && (
              <Button
                data-hd-cut-reset
                variant="ghost"
                size="xs"
                onClick={() =>
                  onSave(clearCutLayerOverride(group, layer.id, mode, occurrence, positions))
                }
              >
                <RotateCcw />
                {t('Use inherited')}
              </Button>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 border-t pt-2">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('Bring forward')}
            disabled={group.layers.at(-1) === layer}
            onClick={() => shift(1)}
          >
            <ChevronUp />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('Send backward')}
            disabled={group.layers[0] === layer}
            onClick={() => shift(-1)}
          >
            <ChevronDown />
          </Button>
          <Button
            data-hd-cut-remove-layer
            variant="ghost"
            size="xs"
            className="ml-auto text-destructive"
            onClick={remove}
          >
            <Trash2 />
            {t(group.layers.length > 1 ? 'Remove layer' : 'Remove track')}
          </Button>
        </div>
      </fieldset>
    </aside>
  );
}
