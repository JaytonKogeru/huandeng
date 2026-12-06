import { EyeOff, Layers, Pin, Plus } from 'lucide-react';
import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useHuandengLocale } from '@/lib/huandeng-locale';
import { capturePointerGesture } from '@/lib/pointer-gesture';
import { cutAxisDestination, cutColumnWindow, cutRouteKey } from '@/lib/pptd-cut-workbench';
import { projectSlideTitle } from '@/lib/pptd-project-source';
import {
  type CutGroup,
  type CutScope,
  cutGroupIncludes,
  cutOccurrenceId,
  MAX_CUT_GROUPS,
  resolveCutRange,
} from '../../../pptd/cut-sheet';
import type { PageSize, PageSnapshot } from '../../../pptd/types';
import { Button } from '../ui/button';
import { CutAxisThumbnail } from './cut-axis-thumbnail';
import { useCutSteps } from './cut-key-steps';
import { CutOccurrenceSelect } from './cut-occurrence-select';
import type { PptdTheme } from './renderer';

const TRACK_ACCENTS = ['#648ab1', '#9871a3', '#b27a59', '#528c75', '#aa8860', '#507a9c'];
const AXIS_MIN = 104;
const AXIS_HEADER = 80;
const ROW_HEIGHT = 28;
const scopeInput = 'h-7 min-w-0 max-w-40 rounded-md border bg-background px-1.5 text-xs';

export function CutAxis({
  viewport,
  pages,
  previews,
  size,
  theme,
  groups,
  group,
  occurrence,
  active,
  positions,
  busy,
  saving,
  readonly,
  onAdd,
  onSave,
  onTrack,
  onSelect,
  onNavigate,
  registerButton,
}: {
  viewport: RefObject<HTMLDivElement | null>;
  pages: PageSnapshot[];
  previews: ReadonlyMap<string, PageSnapshot>;
  size: PageSize;
  theme: PptdTheme;
  groups: CutGroup[];
  group?: CutGroup;
  occurrence: string;
  active?: string;
  positions: ReadonlyMap<string, number>;
  busy: boolean;
  saving: RefObject<boolean>;
  readonly: boolean;
  onAdd: () => void;
  onSave: (group: CutGroup) => Promise<boolean>;
  onTrack: (id: string) => void;
  onSelect: (entry: PageSnapshot, trackId?: string) => void;
  onNavigate: (key: string, current: string) => boolean;
  registerButton: (id: string, node: HTMLElement | null) => void;
}) {
  const { t } = useHuandengLocale();
  const section = useRef<HTMLElement>(null);
  const resize = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => resize.current?.(), []);
  const [available, setAvailable] = useState(280);
  const [preferred, setPreferred] = useState<number>();
  const [columns, setColumns] = useState({ start: 0, end: Math.min(32, pages.length) });
  useLayoutEffect(() => {
    const view = viewport.current;
    if (!view) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const sidebar = rem * 9;
      const width = Math.max(rem * 7.75, (view.clientWidth - sidebar) / Math.max(1, pages.length));
      const next = cutColumnWindow(pages.length, view.scrollLeft, view.clientWidth, width, sidebar);
      setColumns((previous) =>
        previous.start === next.start && previous.end === next.end ? previous : next,
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    view.addEventListener('scroll', schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(view);
    return () => {
      cancelAnimationFrame(frame);
      view.removeEventListener('scroll', schedule);
      observer.disconnect();
    };
  }, [viewport, pages.length]);
  useLayoutEffect(() => {
    const container = section.current?.parentElement;
    if (!container) return;
    const measure = () =>
      setAvailable(Math.max(AXIS_MIN, Math.min(460, Math.floor(container.clientHeight - 238))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);
  const contentHeight = AXIS_HEADER + Math.max(1, groups.length) * ROW_HEIGHT;
  const limit = Math.min(available, contentHeight + 8);
  const desired = preferred ?? Math.min(175, contentHeight);
  const height = Math.max(AXIS_MIN, Math.min(limit, desired));
  const maxTracks = groups.length >= MAX_CUT_GROUPS;
  const select = (scope: CutScope) => group && void onSave({ ...group, scope });
  const selectMode = (kind: CutScope['kind']) => {
    if (kind === 'range' && pages.length)
      select({
        kind,
        from: cutOccurrenceId(pages[0]),
        to: cutOccurrenceId(pages[pages.length - 1]),
      });
    else if (kind === 'pages') select({ kind, occurrenceIds: occurrence ? [occurrence] : [] });
    else select({ kind: 'all' });
  };

  return (
    <section
      ref={section}
      className="shrink-0 border-t border-border bg-background"
      data-hd-cut-axis
      data-hd-focus-region="cut-axis"
      tabIndex={-1}
      aria-label={t('Slide sequence')}
    >
      <hr
        tabIndex={0}
        aria-label={t('Resize track area')}
        aria-orientation="horizontal"
        aria-valuemin={AXIS_MIN}
        aria-valuemax={limit}
        aria-valuenow={height}
        data-hd-cut-resize
        title={t('Resize track area')}
        className="m-0 h-2.5 w-full touch-none cursor-row-resize border-0 bg-center bg-no-repeat [background-image:linear-gradient(var(--border),var(--border))] [background-size:1.75rem_2px] hover:bg-muted focus-visible:outline focus-visible:outline-ring"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          resize.current?.();
          const y = event.clientY;
          const previous = preferred;
          resize.current = capturePointerGesture({
            target: event.currentTarget,
            pointerId: event.pointerId,
            onMove: (next) =>
              setPreferred(Math.max(AXIS_MIN, Math.min(limit, height + y - next.clientY))),
            onFinish: (cancelled) => {
              resize.current = undefined;
              if (cancelled) setPreferred(previous);
            },
          });
        }}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          const next = {
            ArrowUp: height + 24,
            ArrowDown: height - 24,
            Home: AXIS_MIN,
            End: limit,
          }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          setPreferred(Math.max(AXIS_MIN, Math.min(limit, next)));
        }}
      />
      {group && (
        <fieldset
          disabled={readonly || busy}
          className="mx-0 flex min-h-8 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 border-b px-2 py-1 text-xs"
          aria-label={t('Track visibility')}
        >
          <label className="flex shrink-0 items-center gap-1.5">
            <span className="font-medium">{t('Show track on')}</span>
            <select
              data-hd-cut-scope
              aria-label={t('Show track on')}
              className={scopeInput}
              value={group.scope.kind}
              onChange={(event) => selectMode(event.target.value as CutScope['kind'])}
            >
              <option value="all">{t('All pages')}</option>
              <option value="range">{t('Page range')}</option>
              <option value="pages">{t('Selected pages')}</option>
            </select>
          </label>
          {group.scope.kind === 'range' && (
            <div className="flex min-w-0 items-center gap-1">
              <CutOccurrenceSelect
                value={group.scope.from}
                pages={pages}
                name={t('First track page')}
                className={scopeInput}
                onChange={(from) =>
                  group.scope.kind === 'range' && select({ ...group.scope, from })
                }
              />
              <span className="text-muted-foreground">{t('through')}</span>
              <CutOccurrenceSelect
                value={group.scope.to}
                pages={pages}
                name={t('Last track page')}
                className={scopeInput}
                onChange={(to) => group.scope.kind === 'range' && select({ ...group.scope, to })}
              />
            </div>
          )}
          {group.scope.kind === 'pages' ? (
            <span className="text-muted-foreground">{t('Select pages in this track row.')}</span>
          ) : (
            pages.some((page) => page.data.pageType === 'section') && (
              <label className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                <input
                  type="checkbox"
                  checked={group.includeDividers === true}
                  onChange={(event) =>
                    void onSave({ ...group, includeDividers: event.target.checked })
                  }
                />
                {t('Also show on dividers')}
              </label>
            )
          )}
        </fieldset>
      )}
      <div
        ref={viewport}
        data-hd-cut-scroll
        className="overflow-auto [scrollbar-width:thin]"
        style={{ height }}
      >
        <div
          className="grid items-stretch"
          style={{
            width: `max(100%, ${9 + pages.length * 7.75}rem)`,
            gridTemplateColumns: pages.length
              ? `9rem repeat(${pages.length}, minmax(0, 1fr))`
              : '1fr',
          }}
        >
          <div className="sticky top-0 left-0 z-30 flex min-w-0 items-start justify-between gap-1 border-b border-r bg-background px-2 py-2">
            <div className="min-w-0">
              <h2 className="text-[11px] font-semibold">{t('Slide sequence')}</h2>
              <span
                className="text-[10px] text-muted-foreground"
                data-hd-cut-limit={maxTracks ? '' : undefined}
              >
                {t(maxTracks ? 'Limit: {limit} tracks' : '{count} tracks', {
                  limit: MAX_CUT_GROUPS,
                  count: groups.length,
                })}
              </span>
            </div>
            <Button
              data-hd-cut-add
              size="icon-xs"
              variant="ghost"
              aria-label={t('Add track')}
              title={t('Add track')}
              disabled={readonly || busy || !pages.length || maxTracks}
              onClick={onAdd}
            >
              <Plus />
            </Button>
          </div>
          {pages.map((entry, index) => {
            const id = cutRouteKey(entry);
            const occurrence = cutOccurrenceId(entry);
            const preview = previews.get(occurrence);
            const title = projectSlideTitle(entry, t('Untitled slide'));
            const label = [
              `${index + 1}. ${title}`,
              entry.metadata.hidden && t('Hidden slide'),
              entry.versionId && t('Pinned source version'),
            ]
              .filter(Boolean)
              .join(' · ');
            return (
              <div
                key={id}
                className="sticky top-0 z-20 min-w-0 border-b border-r border-border/75 bg-background p-1"
              >
                <div
                  className={`relative flex h-[4.5rem] w-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-sm px-1 py-0.5 ${id === active ? 'bg-secondary shadow-[inset_0_-2px_var(--brand)]' : ''}`}
                >
                  <div className="pointer-events-none h-[3rem] w-full max-w-36" aria-hidden="true">
                    {preview && <CutAxisThumbnail page={preview} size={size} theme={theme} />}
                  </div>
                  <span
                    aria-hidden="true"
                    className="flex min-h-4 w-full min-w-0 items-center justify-center gap-1 text-[11px]"
                  >
                    <span className="tabular-nums text-muted-foreground">{index + 1}</span>
                    <span className="truncate">{title}</span>
                    {entry.metadata.hidden && (
                      <EyeOff
                        className="size-3 shrink-0 text-muted-foreground"
                        aria-label={t('Hidden slide')}
                      />
                    )}
                    {entry.versionId && (
                      <Pin
                        className="size-3 shrink-0 text-muted-foreground"
                        aria-label={t('Pinned source version')}
                      />
                    )}
                  </span>
                  <button
                    type="button"
                    ref={(node) => registerButton(id, node)}
                    title={label}
                    aria-label={label}
                    data-hd-cut-entry={id}
                    data-hd-cut-occurrence={occurrence}
                    tabIndex={id === active ? 0 : -1}
                    aria-pressed={id === active}
                    className="absolute inset-0 rounded-sm hover:bg-foreground/5 focus-visible:outline focus-visible:outline-ring"
                    onClick={() => onSelect(entry)}
                    onKeyDown={(event) => {
                      if (
                        event.altKey ||
                        event.ctrlKey ||
                        event.metaKey ||
                        event.shiftKey ||
                        event.nativeEvent.isComposing
                      )
                        return;
                      if (!onNavigate(event.key, id)) return;
                      event.preventDefault();
                      event.stopPropagation();
                    }}
                  />
                </div>
              </div>
            );
          })}
          {groups.length === 0 && pages.length > 0 && (
            <p className="col-span-full m-0 px-2.5 py-1.5 text-[11px] text-muted-foreground">
              {t('Add a track to put the same layers across pages.')}
            </p>
          )}
          {groups.map((item, index) => (
            <CutTrackRow
              key={item.id}
              group={item}
              accent={TRACK_ACCENTS[index % TRACK_ACCENTS.length]}
              pages={pages}
              columns={columns}
              positions={positions}
              active={active}
              selected={item.id === group?.id}
              readonly={readonly}
              busy={busy}
              saving={saving}
              selectTrack={() => onTrack(item.id)}
              onScope={(scope) => onSave({ ...item, scope })}
              onSelect={(entry) => onSelect(entry, item.id)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function CutTrackRow({
  group,
  accent,
  pages,
  columns,
  positions,
  active,
  selected,
  readonly,
  busy,
  saving,
  selectTrack,
  onScope,
  onSelect,
}: {
  group: CutGroup;
  accent: string;
  pages: PageSnapshot[];
  columns: { start: number; end: number };
  positions: ReadonlyMap<string, number>;
  active?: string;
  selected: boolean;
  readonly: boolean;
  busy: boolean;
  saving: RefObject<boolean>;
  selectTrack: () => void;
  onScope: (scope: CutScope) => Promise<boolean>;
  onSelect: (entry: PageSnapshot) => void;
}) {
  const { t } = useHuandengLocale();
  const title = group.title;
  const [draft, setDraft] = useState<readonly [number, number]>();
  const [focusedCell, setFocusedCell] = useState<string>();
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (focusedCell && row.current?.contains(document.activeElement))
      row.current
        .querySelector<HTMLElement>(`[data-hd-cut-cell="${CSS.escape(focusedCell)}"] button`)
        ?.focus();
  }, [focusedCell]);
  const edges =
    group.scope.kind === 'range'
      ? resolveCutRange(group.scope.from, group.scope.to, positions)
      : group.scope.kind === 'all' && pages.length > 0
        ? ([0, pages.length - 1] as const)
        : undefined;
  const display =
    draft && pages[draft[0]] && pages[draft[1]]
      ? {
          ...group,
          scope: {
            kind: 'range' as const,
            from: cutOccurrenceId(pages[draft[0]]),
            to: cutOccurrenceId(pages[draft[1]]),
          },
        }
      : group;
  const pageSet = display.scope.kind === 'pages' ? new Set(display.scope.occurrenceIds) : undefined;
  const membership = selected && !readonly && !!pageSet;
  const toggle = useCutSteps<string>(busy, saving, (ids) => {
    if (!membership || group.scope.kind !== 'pages') return Promise.resolve(false);
    const next = new Set(group.scope.occurrenceIds);
    for (const id of ids) {
      if (next.has(id)) next.delete(id);
      else next.add(id);
    }
    return onScope({ kind: 'pages', occurrenceIds: [...next] });
  });
  const included = (index: number) => {
    const entry = pages[index];
    return (
      !!entry &&
      (pageSet ? pageSet.has(cutOccurrenceId(entry)) : cutGroupIncludes(display, entry, positions))
    );
  };
  const indices = Array.from(
    { length: Math.max(0, Math.min(pages.length, columns.end) - columns.start) },
    (_, index) => columns.start + index,
  );
  const focusedIndex = focusedCell ? positions.get(focusedCell) : undefined;
  if (focusedIndex !== undefined && !indices.includes(focusedIndex)) indices.push(focusedIndex);
  const local = new Set(group.overrides?.map((entry) => entry.occurrenceId));
  const commit = async (range?: readonly [number, number]) => {
    try {
      if (range && edges && (range[0] !== edges[0] || range[1] !== edges[1]))
        return await onScope({
          kind: 'range',
          from: cutOccurrenceId(pages[range[0]]),
          to: cutOccurrenceId(pages[range[1]]),
        });
      return true;
    } finally {
      setDraft(undefined);
    }
  };
  return (
    <div
      ref={row}
      data-hd-cut-row
      className="relative col-span-full grid grid-cols-subgrid"
      style={{ '--cut-track': accent } as CSSProperties}
    >
      <button
        type="button"
        data-hd-cut-track
        style={{ gridColumn: '1', gridRow: '1' }}
        aria-pressed={selected}
        onClick={selectTrack}
        title={title}
        className="sticky left-0 z-10 flex min-w-0 items-center gap-1.5 border-b border-r border-border bg-background px-2 text-left text-xs font-medium aria-pressed:bg-secondary"
      >
        <Layers className="size-3 shrink-0 text-[var(--cut-track)]" />
        <span className="truncate">{title}</span>
      </button>
      {indices.map((index) => {
        const entry = pages[index];
        const id = cutOccurrenceId(entry);
        const present = included(index);
        const override = local.has(id);
        return (
          <div
            key={id}
            data-hd-cut-cell={id}
            data-hd-cut-active={present ? 'true' : 'false'}
            data-hd-cut-local={override ? 'true' : undefined}
            style={{ gridColumn: String(index + 2), gridRow: '1' }}
            className={
              'relative h-7 border-b border-r border-border/75 ' +
              (cutRouteKey(entry) === active ? 'bg-secondary/55' : '')
            }
          >
            <button
              type="button"
              tabIndex={
                membership && (focusedCell ? focusedCell === id : cutRouteKey(entry) === active)
                  ? 0
                  : -1
              }
              className="absolute inset-0 py-1 hover:bg-muted/55 focus-visible:z-[1] focus-visible:outline focus-visible:outline-ring"
              aria-label={t(
                membership ? 'Show {track} on page {number}' : '{track}, page {number}',
                {
                  track: title,
                  number: index + 1,
                },
              )}
              aria-pressed={membership ? present : undefined}
              aria-busy={membership ? busy : undefined}
              data-hd-cut-membership={membership ? '' : undefined}
              onFocus={membership ? () => setFocusedCell(id) : undefined}
              onClick={() => (membership ? toggle(id) : onSelect(entry))}
              onKeyDown={(event) => {
                if (
                  !membership ||
                  event.altKey ||
                  event.ctrlKey ||
                  event.metaKey ||
                  event.shiftKey ||
                  event.nativeEvent.isComposing
                )
                  return;
                const target = cutAxisDestination(pages.map(cutOccurrenceId), id, event.key);
                if (target === null) return;
                event.preventDefault();
                event.stopPropagation();
                setFocusedCell(target);
                event.currentTarget
                  .closest('[data-hd-cut-scroll]')
                  ?.querySelector<HTMLElement>(`[data-hd-cut-occurrence="${CSS.escape(target)}"]`)
                  ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
              }}
            >
              {present && (
                <span
                  className={[
                    'flex h-full items-center justify-center border-y border-[color-mix(in_srgb,var(--cut-track)_48%,transparent)] text-[var(--cut-track)]',
                    selected
                      ? 'bg-[color-mix(in_srgb,var(--cut-track)_32%,transparent)]'
                      : 'bg-[color-mix(in_srgb,var(--cut-track)_19%,transparent)]',
                    included(index - 1) ? '' : 'ml-1 rounded-s-md border-s',
                    included(index + 1) ? '' : 'mr-1 rounded-e-md border-e',
                    entry.metadata.hidden ? 'opacity-45' : '',
                  ].join(' ')}
                >
                  {override && (
                    <span
                      className="size-1.5 rounded-full bg-current"
                      title={t('Local layer override')}
                    />
                  )}
                </span>
              )}
            </button>
          </div>
        );
      })}
      {selected &&
        edges &&
        ([0, 1] as const).map((side) => (
          <CutTrimHandle
            key={side}
            side={side}
            range={edges}
            count={pages.length}
            busy={busy || readonly}
            readonly={readonly}
            saving={saving}
            onDraft={setDraft}
            onCommit={commit}
          />
        ))}
    </div>
  );
}

function CutTrimHandle({
  side,
  range,
  count,
  busy,
  readonly,
  saving,
  onDraft,
  onCommit,
}: {
  side: 0 | 1;
  range: readonly [number, number];
  count: number;
  busy: boolean;
  readonly: boolean;
  saving: RefObject<boolean>;
  onDraft: (next: readonly [number, number]) => void;
  onCommit: (next?: readonly [number, number]) => Promise<boolean>;
}) {
  const { t } = useHuandengLocale();
  const cancel = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancel.current?.(), []);
  useEffect(() => {
    if (busy) cancel.current?.();
  }, [busy]);
  const change = (steps: number, from = range) =>
    side === 0
      ? ([Math.max(0, Math.min(from[1], from[0] + steps)), from[1]] as const)
      : ([from[0], Math.max(from[0], Math.min(count - 1, from[1] + steps))] as const);
  const keyTrim = useCutSteps<number>(busy, saving, (steps) =>
    onCommit(steps.reduce((from, step) => change(step, from), range)),
  );
  const label = t(side === 0 ? 'Drag track start' : 'Drag track end');
  return (
    <button
      type="button"
      className={
        'relative z-[1] h-5 w-2 self-center touch-none cursor-ew-resize rounded-sm bg-[var(--cut-track)] focus-visible:outline focus-visible:outline-ring ' +
        (side === 0 ? 'ml-1 justify-self-start' : 'mr-1 justify-self-end')
      }
      aria-label={label}
      aria-busy={busy}
      aria-disabled={readonly}
      title={label}
      data-hd-cut-trim={side === 0 ? 'start' : 'end'}
      style={{ gridColumn: String(range[side] + 2), gridRow: '1' }}
      onPointerDown={(event) => {
        if (busy || event.button !== 0) return;
        const cell = event.currentTarget.parentElement?.querySelector('[data-hd-cut-cell]');
        const view = event.currentTarget.closest('[data-hd-cut-scroll]');
        const width = cell?.getBoundingClientRect().width ?? 0;
        if (!view || !width) return;
        cancel.current?.();
        const x = event.clientX;
        const scroll = view.scrollLeft;
        let next: readonly [number, number] | undefined;
        cancel.current = capturePointerGesture({
          target: event.currentTarget,
          pointerId: event.pointerId,
          onMove: (event) => {
            const value = change(
              Math.round((event.clientX - x + view.scrollLeft - scroll) / width),
            );
            if (value[0] === (next ?? range)[0] && value[1] === (next ?? range)[1]) return;
            next = value;
            onDraft(value);
          },
          onFinish: (cancelled) => {
            cancel.current = undefined;
            void onCommit(cancelled ? undefined : next);
          },
        });
      }}
      onKeyDown={(event) => {
        if (
          readonly ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          !['ArrowLeft', 'ArrowRight'].includes(event.key)
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        keyTrim(event.key === 'ArrowRight' ? 1 : -1);
      }}
    />
  );
}
