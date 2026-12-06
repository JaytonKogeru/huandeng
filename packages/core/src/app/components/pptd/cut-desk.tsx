import { CircleAlert, ImagePlus, Layers } from 'lucide-react';
import {
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useHuandengLocale } from '@/lib/huandeng-locale';
import { capturePointerGesture } from '@/lib/pointer-gesture';
import type { PptdBackend } from '@/lib/pptd-backend';
import { type CutDraft, CutOverlap, createCutDraft } from '@/lib/pptd-cut-draft';
import {
  type CutEditScope,
  type CutSpanTarget,
  cutAssetLayer,
  cutLayerEdit,
  cutPreset,
  nativeCutLayer,
  patchCutLayer,
} from '@/lib/pptd-cut-layers';
import {
  cutAxisDestination,
  cutRouteKey,
  cutWarningText,
  uniqueCutTrackTitle,
} from '@/lib/pptd-cut-workbench';
import {
  type CutGroup,
  type CutLayer,
  type CutSheet,
  composeCut,
  cutElementId,
  cutOccurrenceId,
} from '../../../pptd/cut-sheet';
import type { Bounds, DeckSnapshot, PageSnapshot, TransactionResult } from '../../../pptd/types';
import { SlideCanvas } from '../slide-canvas';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { AssetLibrary } from './asset-library';
import { CutAxis } from './cut-axis';
import { useCutAxisVisibility } from './cut-axis-thumbnail';
import { useCutSteps } from './cut-key-steps';
import { CutLayerEditor } from './cut-layer-editor';
import { PptdPageRenderer, type PptdTheme } from './renderer';

type Action =
  | { kind: 'add'; groupId?: string }
  | { kind: 'replace'; groupId: string; layerId: string };

type CutSelection = { key?: string; trackId?: string; focusAxis?: boolean };

export function CutDesk({
  source,
  page,
  theme,
  sheet: committedSheet,
  draft,
  onDraft,
  canRetryDraft,
  canDiscardDraft,
  storageWarning,
  backend,
  readonly: documentReadonly,
  externalBusy,
  refreshing = false,
  navigateRef,
  saveRef,
  onSelect,
  onSave,
  undoOperationId,
  onUndo,
}: {
  source: DeckSnapshot;
  page?: PageSnapshot;
  theme: PptdTheme;
  sheet?: CutSheet;
  draft: CutDraft | null;
  onDraft: (draft: CutDraft | null) => void;
  canRetryDraft: boolean;
  canDiscardDraft: boolean;
  storageWarning: boolean;
  backend: PptdBackend;
  readonly: boolean;
  externalBusy: boolean;
  refreshing?: boolean;
  navigateRef: RefObject<((key: string) => void) | null>;
  saveRef?: RefObject<(() => Promise<boolean>) | null>;
  onSelect: (entry: PageSnapshot) => void;
  onSave: (draft: CutDraft) => Promise<TransactionResult>;
  undoOperationId?: string;
  onUndo: (operationId: string) => Promise<boolean>;
}) {
  const { t } = useHuandengLocale();
  const pages = source.pages;
  const size = source.size;
  const sheet = draft?.next ?? committedSheet;
  const groups = sheet?.groups ?? [];
  const axisViewport = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLElement>());
  const upload = useRef<HTMLInputElement>(null);
  const saving = useRef(false);
  const pendingSave = useRef<Promise<TransactionResult | undefined> | undefined>(undefined);
  const importingFile = useRef(false);
  const pendingSelection = useRef<CutSelection>(undefined);
  const [busy, setBusy] = useState(false);
  const readonly = documentReadonly || (!!draft && !busy);
  const selectionBusy = busy || externalBusy || refreshing;
  const [error, setError] = useState<string | null>(null);
  const [overlap, setOverlap] = useState<CutOverlap>();
  const [removed, setRemoved] = useState<{ trackId: string; title: string; operationId: string }>();
  const undoButton = useRef<HTMLButtonElement>(null);
  const [groupId, setGroupId] = useState<string>();
  const [layerId, setLayerId] = useState<string>();
  const [editing, setEditing] = useState<CutEditScope>('shared');
  const [spanDraft, setSpanDraft] = useState<{ key: string; target: CutSpanTarget }>();
  const [action, setAction] = useState<Action | null>(null);
  const [picker, setPicker] = useState<'options' | 'library'>('options');
  const [move, setMove] = useState<{ occurrence: string; id: string; x: number; y: number }>();
  const selected = page && cutRouteKey(page);
  const active = selected ?? (pages[0] && cutRouteKey(pages[0]));
  const routeKeys = useMemo(() => pages.map(cutRouteKey), [pages]);
  const occurrence = page ? cutOccurrenceId(page) : pages[0] ? cutOccurrenceId(pages[0]) : '';
  const spanKey = JSON.stringify([
    source.deckId,
    source.presentationId,
    source.metadataRevision,
    occurrence,
    groupId,
    layerId,
    editing,
  ]);
  const spanTarget = spanDraft?.key === spanKey ? spanDraft.target : undefined;
  const uploadScope = JSON.stringify([
    source.deckId,
    source.presentationId,
    source.manifestRevision,
    source.metadataRevision,
    occurrence,
    editing,
  ]);
  const currentUploadScope = useRef(uploadScope);
  currentUploadScope.current = uploadScope;
  const uploadBlocked = useRef(readonly || externalBusy || refreshing);
  uploadBlocked.current = readonly || externalBusy || refreshing;
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const thumbnailIds = useCutAxisVisibility(axisViewport, pages);
  const positions = useMemo(
    () => new Map(pages.map((item, index) => [cutOccurrenceId(item), index])),
    [pages],
  );
  const baseCut = useMemo(() => {
    const targets = new Set(thumbnailIds);
    if (occurrence) targets.add(occurrence);
    return composeCut(source, sheet, { onlyOccurrences: targets });
  }, [source, sheet, occurrence, thumbnailIds]);
  const hidden = page?.metadata.hidden === true;
  const cut = useMemo(
    () =>
      hidden
        ? composeCut(source, sheet, { includeHidden: true, onlyOccurrences: new Set([occurrence]) })
        : baseCut,
    [baseCut, source, sheet, occurrence, hidden],
  );
  const preview = cut.pages.find((entry) => cutOccurrenceId(entry) === occurrence) ?? page;
  const thumbnails = useMemo(() => {
    const result = new Map<string, PageSnapshot>();
    for (const entry of baseCut.pages) {
      const key = cutOccurrenceId(entry);
      if (thumbnailIds.has(key)) result.set(key, key === occurrence && preview ? preview : entry);
    }
    return result;
  }, [baseCut.pages, occurrence, preview, thumbnailIds]);
  const group = groups.find((item) => item.id === groupId);
  const layer = group?.layers.find((item) => item.id === layerId) ?? group?.layers[0];
  const edit = group && layer && cutLayerEdit(group, layer, editing, occurrence, positions);
  const handleId =
    group && layer && page
      ? cutElementId(group.id, layer.id, new Set(page.data.elements.map((item) => item.elementId)))
      : undefined;
  const handle = handleId
    ? preview?.data.elements.find((item) => item.elementId === handleId)
    : undefined;
  const shadow = edit?.positionOverride
    ? t('{scope} position', { scope: t(editing === 'shared' ? 'Shared' : 'This span') })
    : undefined;
  const editingBounds: Bounds | undefined =
    handle?.bounds &&
    (shadow && edit
      ? [
          edit.effective.bounds[0] * size[0],
          edit.effective.bounds[1] * size[1],
          handle.bounds[2],
          handle.bounds[3],
        ]
      : handle.bounds);
  const moved = move?.occurrence === occurrence && move.id === handleId ? move : undefined;
  const screenPage =
    preview && moved && !shadow && handle?.bounds
      ? {
          ...preview,
          data: {
            ...preview.data,
            elements: preview.data.elements.map((item) =>
              item === handle
                ? {
                    ...item,
                    bounds: [
                      moved.x * size[0],
                      moved.y * size[1],
                      handle.bounds?.[2] ?? 0,
                      handle.bounds?.[3] ?? 0,
                    ] as Bounds,
                  }
                : item,
            ),
          },
        }
      : preview;
  const warnings = cut.diagnostics.filter(
    (diagnostic) =>
      diagnostic.code === 'CUT_ANCHOR_MISSING' || diagnostic.code === 'CUT_ASSET_UNAVAILABLE',
  );
  const removableUndo = removed?.operationId === undoOperationId ? removed : undefined;
  useEffect(() => {
    if (active)
      buttons.current.get(active)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  useEffect(() => {
    if (removableUndo && document.activeElement === document.body) undoButton.current?.focus();
  }, [removableUndo]);

  function submit(change: CutDraft): Promise<TransactionResult | undefined> {
    if (saving.current) return Promise.resolve(undefined);
    const promise = performSubmit(change);
    pendingSave.current = promise;
    void promise.finally(() => {
      if (pendingSave.current === promise) pendingSave.current = undefined;
    });
    return promise;
  }

  async function performSubmit(change: CutDraft) {
    if (saving.current) return undefined;
    saving.current = true;
    setBusy(true);
    setError(null);
    setOverlap(undefined);
    try {
      const receipt = await onSave(change);
      onDraft(null);
      setSpanDraft(undefined);
      if (!receipt.noOp) setRemoved(undefined);
      return receipt;
    } catch (failure) {
      setOverlap(failure instanceof CutOverlap ? failure : undefined);
      setError(failure instanceof Error ? failure.message : String(failure));
      return undefined;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  async function save(groups: CutGroup[]) {
    if (readonly || externalBusy || refreshing || saving.current || importingFile.current)
      return undefined;
    const change = createCutDraft(source, {
      schemaVersion: 1,
      sequenceId: source.presentationId ?? null,
      groups,
    });
    onDraft(change);
    return submit(change);
  }
  const recovery =
    draft && !busy ? (
      <TrackRecovery
        draft={draft}
        reason={
          overlap
            ? t('Track “{track}” also changed in the saved version. Your draft is shown below.', {
                track: overlap.track,
              })
            : error
              ? t(error)
              : null
        }
        storageWarning={storageWarning}
        canRetry={canRetryDraft}
        canDiscard={canDiscardDraft}
        onRetry={async () => {
          if (await submit(draft)) {
            const added = draft.next.groups.find(
              (track) => !draft.base.groups.some((before) => before.id === track.id),
            );
            if (added) {
              setGroupId(added.id);
              setLayerId(added.layers[0]?.id);
            }
            setAction(null);
          }
        }}
        onSaveCopy={
          overlap && draft.next.groups.some((track) => track.id === overlap.trackId)
            ? async () => {
                const original = draft.next.groups.find((track) => track.id === overlap.trackId);
                if (!original || !canRetryDraft) return;
                const saved = committedSheet?.groups ?? [];
                const copy = {
                  ...original,
                  id: crypto.randomUUID(),
                  title: uniqueCutTrackTitle(
                    t('{track} (my copy)', { track: original.title }),
                    t('Track'),
                    saved,
                  ),
                };
                const next = createCutDraft(source, { ...draft.next, groups: [...saved, copy] });
                onDraft(next);
                if (await submit(next)) {
                  setGroupId(copy.id);
                  setLayerId(copy.layers[0]?.id);
                  setAction(null);
                }
              }
            : undefined
        }
        onDiscard={() => {
          onDraft(null);
          setError(null);
          setOverlap(undefined);
          setAction(null);
        }}
      />
    ) : null;

  const selectTrack = useCallback(
    (id: string) => {
      if (groupId !== id) {
        setLayerId(undefined);
        setEditing('shared');
      }
      setGroupId(id);
    },
    [groupId],
  );
  const applySelection = useCallback(
    (selection: CutSelection) => {
      const target = selection.key && pages.find((entry) => cutRouteKey(entry) === selection.key);
      if (selection.trackId) selectTrack(selection.trackId);
      if (target) {
        onSelect(target);
        if (selection.focusAxis) buttons.current.get(cutRouteKey(target))?.focus();
      }
    },
    [onSelect, pages, selectTrack],
  );
  useEffect(() => {
    if (selectionBusy || !pendingSelection.current) return;
    let cancelled = false;
    // Key repeats drain in the same effect flush. Let them take the write lock first.
    queueMicrotask(() => {
      const pending = pendingSelection.current;
      if (cancelled || saving.current || !pending) return;
      pendingSelection.current = undefined;
      applySelection(pending);
    });
    return () => {
      cancelled = true;
    };
  }, [selectionBusy, applySelection]);
  const requestSelection = (selection: CutSelection) => {
    if (selectionBusy || saving.current) {
      pendingSelection.current = selection;
      return;
    }
    pendingSelection.current = undefined;
    applySelection(selection);
  };
  const navigate = (key: string, current?: string, focusAxis?: boolean) => {
    const target = cutAxisDestination(routeKeys, current, key, pendingSelection.current?.key);
    if (target === null) return false;
    requestSelection({ key: target, trackId: pendingSelection.current?.trackId, focusAxis });
    return true;
  };
  useImperativeHandle(navigateRef, () => (key) => {
    const params = new URLSearchParams(window.location.search);
    navigate(key, params.get('occurrence') ?? params.get('page') ?? active);
  });
  useImperativeHandle(saveRef, () => async () => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest('[data-hd-cut-inspector]')) active.blur();
    await Promise.resolve();
    if (pendingSave.current) return !!(await pendingSave.current);
    if (externalBusy || refreshing) return false;
    if (!draft) return true;
    return canRetryDraft ? !!(await submit(draft)) : false;
  });
  const open = (action: Action, mode: typeof picker = 'options') => {
    setError(null);
    setPicker(mode);
    setAction(action);
  };
  const saveLayer = async (next: CutLayer, name: string, action: Action) => {
    const target = groups.find((item) => item.id === action.groupId);
    if (action.kind === 'replace' && target) {
      const patched = patchCutLayer(
        target,
        action.layerId,
        editing,
        occurrence,
        positions,
        { properties: { src: next.element.src, sourceName: next.element.sourceName } },
        spanTarget,
      );
      if (await save(groups.map((item) => (item === target ? patched : item)))) setAction(null);
      return;
    }
    const updated: CutGroup = target
      ? { ...target, layers: [...target.layers, next] }
      : {
          id: crypto.randomUUID(),
          title: uniqueCutTrackTitle(name, t('Track'), groups),
          scope: { kind: 'all' },
          layers: [next],
        };
    if (
      await save(
        target ? groups.map((item) => (item === target ? updated : item)) : [...groups, updated],
      )
    ) {
      setGroupId(updated.id);
      setLayerId(next.id);
      setEditing('shared');
      setAction(null);
    }
  };
  const addFile = async (file: File, action: Action) => {
    if (readonly || externalBusy || refreshing || saving.current || importingFile.current) return;
    importingFile.current = true;
    setError(null);
    setBusy(true);
    try {
      const asset = await backend.importImage(file);
      if (
        !mounted.current ||
        currentUploadScope.current !== uploadScope ||
        uploadBlocked.current ||
        saving.current
      ) {
        setError(
          'The editing target changed. The imported asset is retained in the library; select the target again.',
        );
        return;
      }
      importingFile.current = false;
      await saveLayer(cutAssetLayer(asset, size), asset.name.replace(/\.[^.]+$/, ''), action);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      importingFile.current = false;
      setBusy(false);
    }
  };
  async function updateTrack(next: CutGroup | null) {
    if (!group) return false;
    const saved = await save(
      next
        ? groups.map((item) => (item === group ? next : item))
        : groups.filter((item) => item !== group),
    );
    if (saved && !next) {
      setGroupId(undefined);
      if (!saved.noOp)
        setRemoved({ trackId: group.id, title: group.title, operationId: saved.operationId });
    }
    return !!saved;
  }
  const undoRemoval = async () => {
    if (!removableUndo || readonly || saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      if (await onUndo(removableUndo.operationId)) {
        setGroupId(removableUndo.trackId);
        setLayerId(undefined);
        setEditing('shared');
      }
      setRemoved(undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <section data-hd-cut-desk aria-busy={busy} className="flex min-h-0 flex-1 flex-col bg-canvas">
      {!action && recovery}
      {error && !draft && !action && <TrackSaveAlert reason={error} />}
      {!error && warnings.length > 0 && (
        <p
          role="status"
          data-hd-cut-notice
          className="m-0 shrink-0 border-b bg-background px-3 py-1.5 text-xs text-foreground"
        >
          {warnings.map((warning) => cutWarningText(warning, t)).join(' ')}
        </p>
      )}
      {removableUndo && !error && !action && (
        <div
          role="status"
          data-hd-cut-removal
          className="flex shrink-0 items-center justify-between gap-2 border-b bg-background px-3 py-1 text-xs"
        >
          <span>{t('Removed track {track}.', { track: removableUndo.title })}</span>
          <Button
            data-hd-cut-removal-undo
            ref={undoButton}
            variant="outline"
            size="xs"
            disabled={busy || readonly}
            onClick={() => void undoRemoval()}
          >
            {t('撤销')}
          </Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <section
          className="min-h-0 min-w-0 flex-1 p-3"
          data-hd-cut-preview
          data-hd-focus-region="cut-preview"
          tabIndex={-1}
          aria-label={t('Cut preview')}
        >
          {screenPage ? (
            <SlideCanvas width={size[0]} height={size[1]}>
              <PptdPageRenderer
                key={cutRouteKey(screenPage)}
                page={screenPage}
                size={size}
                theme={theme}
              />
              {group && layer && editingBounds && handleId && (
                <CutLayerMove
                  key={`${occurrence}:${group.id}:${layer.id}:${editing}`}
                  bounds={editingBounds}
                  shadow={shadow}
                  size={size}
                  moved={moved}
                  busy={selectionBusy || readonly}
                  readonly={readonly}
                  saving={saving}
                  onMove={(x, y) => setMove({ occurrence, id: handleId, x, y })}
                  onCommit={async (position) => {
                    try {
                      return position
                        ? await updateTrack(
                            patchCutLayer(
                              group,
                              layer.id,
                              editing,
                              occurrence,
                              positions,
                              {
                                bounds: position,
                              },
                              spanTarget,
                            ),
                          )
                        : true;
                    } finally {
                      setMove(undefined);
                    }
                  }}
                />
              )}
            </SlideCanvas>
          ) : (
            <p className="p-5 text-sm text-muted-foreground">
              {t('No Slides in this collection.')}
            </p>
          )}
        </section>
        {group && layer && edit && occurrence && (
          <CutLayerEditor
            group={group}
            layer={layer}
            pages={pages}
            positions={positions}
            occurrence={occurrence}
            mode={editing}
            edit={edit}
            spanTarget={spanTarget}
            onSpanTarget={(target) => setSpanDraft({ key: spanKey, target })}
            busy={selectionBusy}
            readonly={readonly}
            changeMode={setEditing}
            selectLayer={setLayerId}
            onSave={updateTrack}
            addLayer={() => open({ kind: 'add', groupId: group.id })}
            replaceAsset={() =>
              open({ kind: 'replace', groupId: group.id, layerId: layer.id }, 'library')
            }
            close={() => {
              if (!saving.current) setGroupId(undefined);
            }}
          />
        )}
      </div>
      <CutAxis
        viewport={axisViewport}
        pages={pages}
        previews={thumbnails}
        size={size}
        theme={theme}
        groups={groups}
        group={group}
        active={active}
        occurrence={occurrence}
        positions={positions}
        busy={selectionBusy}
        saving={saving}
        readonly={readonly}
        onAdd={() => open({ kind: 'add' })}
        onSave={updateTrack}
        onTrack={(trackId) => requestSelection({ trackId })}
        onSelect={(entry, trackId) =>
          requestSelection({ key: cutRouteKey(entry), trackId, focusAxis: true })
        }
        onNavigate={(key, id) => navigate(key, id, true)}
        registerButton={(id, node) => {
          if (node) buttons.current.set(id, node);
          else buttons.current.delete(id);
        }}
      />
      <Dialog
        open={!!action}
        onOpenChange={(open) => {
          if (!open && !busy) setAction(null);
        }}
      >
        <DialogContent
          data-hd-cut-add-dialog
          className="max-h-[calc(100dvh-3rem)] overflow-auto sm:max-w-lg"
        >
          <DialogHeader>
            <DialogTitle>
              {t(
                action?.kind === 'replace'
                  ? 'Replace asset'
                  : action?.groupId
                    ? 'Add layer'
                    : 'Add track',
              )}
            </DialogTitle>
            <DialogDescription>
              {t('Track layers are separate from the source slides.')}
            </DialogDescription>
          </DialogHeader>
          {action && recovery}
          {action && error && !draft && <TrackSaveAlert reason={error} inDialog />}
          {action && !draft && picker === 'options' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="brand" onClick={() => setPicker('library')}>
                  <Layers />
                  {t('Project assets')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => upload.current?.click()}
                >
                  <ImagePlus />
                  {t('Import asset')}
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['label', 'Label'],
                    ['number', 'Page number'],
                    ['progress', 'Progress'],
                    ['shape', 'Shape'],
                  ] as const
                ).map(([preset, label]) => (
                  <Button
                    key={preset}
                    data-hd-cut-preset={preset}
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void saveLayer(cutPreset(preset, size, t(label)), t(label), action)
                    }
                  >
                    {t(label)}
                  </Button>
                ))}
              </div>
              {!!page?.data.elements.some(
                (element) => element.bounds && element.elementType !== 'group' && !element.children,
              ) && (
                <label className="block rounded-md border px-3 py-2.5 text-xs text-muted-foreground">
                  {t('Copy a layer from this slide')}
                  <select
                    aria-label={t('Copy a layer from this slide')}
                    value=""
                    className="mt-1 h-8 w-full rounded-md border bg-background px-2"
                    onChange={(event) => {
                      const element = page.data.elements.find(
                        (item) => item.elementId === event.target.value,
                      );
                      const copy = element && nativeCutLayer(element, size);
                      if (copy)
                        void saveLayer(
                          copy,
                          typeof element?.sourceName === 'string' ? element.sourceName : t('Track'),
                          action,
                        );
                    }}
                  >
                    <option value="">{t('Choose a layer')}</option>
                    {page.data.elements
                      .filter(
                        (element) =>
                          element.bounds && element.elementType !== 'group' && !element.children,
                      )
                      .map((element) => (
                        <option key={element.elementId} value={element.elementId}>
                          {String(
                            element.content?.text ?? element.sourceName ?? element.elementType,
                          ).slice(0, 100)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            </div>
          )}
          {action && !draft && picker === 'library' && (
            <AssetLibrary
              disabled={busy || readonly}
              loadAssets={(options) => backend.assets(options)}
              refreshKey={source.sequence}
              insertLabel={t(action.kind === 'replace' ? 'Replace asset' : 'Add to track')}
              onSelectUsage={(usage) => {
                const match = pages.find((item) => item.pageId === usage.pageId);
                if (match) onSelect(match);
              }}
              onInsert={async (asset, dimensions) => {
                await saveLayer(
                  cutAssetLayer({ path: asset.path, name: asset.displayName, ...dimensions }, size),
                  asset.displayName,
                  action,
                );
              }}
              onImport={async (files) => {
                if (files[0]) await addFile(files[0], action);
              }}
            />
          )}
          <input
            ref={upload}
            type="file"
            data-hd-cut-upload
            className="hidden"
            accept="image/png,image/jpeg,image/svg+xml,image/gif,image/webp"
            aria-label={t('Import asset')}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file && action) void addFile(file, action);
            }}
          />
        </DialogContent>
      </Dialog>
    </section>
  );
}

export function TrackRecovery({
  draft,
  reason,
  canRetry,
  canDiscard,
  storageWarning,
  onRetry,
  onSaveCopy,
  onDiscard,
}: {
  draft: CutDraft;
  reason: string | null;
  canRetry: boolean;
  canDiscard: boolean;
  storageWarning: boolean;
  onRetry: () => Promise<void>;
  onSaveCopy?: () => Promise<void>;
  onDiscard: () => void;
}) {
  const { t } = useHuandengLocale();
  const [confirm, setConfirm] = useState(false);
  const [copy, setCopy] = useState<'idle' | 'copied' | 'manual'>('idle');
  const json = () => JSON.stringify(draft, null, 2);
  return (
    <section
      data-hd-cut-draft
      data-hd-cut-save-error
      className="shrink-0 border-b border-border bg-background px-3 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1" role="alert">
          <strong className="block text-sm">{t('Unsaved track draft')}</strong>
          <p className="m-0 mt-0.5 text-muted-foreground">
            {reason || t('Your track edit is kept in this tab. Retry to save it.')}
          </p>
          {storageWarning && (
            <p>{t('Tab storage is unavailable. Copy the draft before closing.')}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {confirm ? (
            <>
              <Button size="xs" variant="outline" onClick={() => setConfirm(false)}>
                {t('取消')}
              </Button>
              <Button
                size="xs"
                variant="destructive"
                data-hd-cut-confirm-discard
                disabled={!canDiscard}
                onClick={onDiscard}
              >
                {t('Discard my track edit')}
              </Button>
            </>
          ) : (
            <>
              {onSaveCopy && (
                <Button
                  size="xs"
                  variant="outline"
                  data-hd-cut-save-copy
                  disabled={!canRetry}
                  onClick={() => void onSaveCopy()}
                >
                  {t('Save as new track')}
                </Button>
              )}
              <Button
                size="xs"
                variant="outline"
                data-hd-cut-retry
                disabled={!canRetry}
                onClick={() => void onRetry()}
              >
                {t('Retry save')}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                data-hd-cut-copy
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(json());
                    setCopy('copied');
                  } catch {
                    setCopy('manual');
                  }
                }}
              >
                {t(copy === 'copied' ? 'Draft copied' : 'Copy draft')}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                data-hd-cut-discard
                disabled={!canDiscard}
                onClick={() => setConfirm(true)}
              >
                {t('Discard draft')}
              </Button>
            </>
          )}
        </div>
      </div>
      {copy === 'manual' && (
        <textarea
          aria-label={t('Copy draft')}
          readOnly
          value={json()}
          onFocus={(event) => event.currentTarget.select()}
          className="mt-2 block w-full rounded border bg-background p-1"
        />
      )}
    </section>
  );
}

function TrackSaveAlert({ reason, inDialog }: { reason: string; inDialog?: boolean }) {
  const { t } = useHuandengLocale();
  return (
    <p
      role="alert"
      data-hd-cut-save-error
      className={
        'm-0 flex shrink-0 items-start gap-1.5 border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs text-foreground ' +
        (inDialog ? 'rounded-md border' : 'border-b')
      }
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-destructive" />
      <span>
        <strong>{t('Track change was not saved.')}</strong> {reason}
      </span>
    </p>
  );
}

const cutCoordinate = (value: number) => Math.round(Math.max(-1, Math.min(1, value)) * 1000) / 1000;

function CutLayerMove({
  bounds,
  shadow,
  size,
  moved,
  busy,
  readonly,
  saving,
  onMove,
  onCommit,
}: {
  bounds: Bounds;
  shadow?: string;
  size: DeckSnapshot['size'];
  moved?: { x: number; y: number };
  busy: boolean;
  readonly: boolean;
  saving: RefObject<boolean>;
  onMove: (x: number, y: number) => void;
  onCommit: (position?: { x?: number; y?: number }) => Promise<boolean>;
}) {
  const { t } = useHuandengLocale();
  const cancel = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cancel.current?.(), []);
  useEffect(() => {
    if (busy) cancel.current?.();
  }, [busy]);
  const x = bounds[0] / size[0],
    y = bounds[1] / size[1];
  const keyMove = useCutSteps<{ axis: 'x' | 'y'; step: number }>(busy, saving, (steps) => {
    const original = { x: cutCoordinate(x), y: cutCoordinate(y) };
    const next = { ...original };
    for (const { axis, step } of steps) next[axis] = cutCoordinate(next[axis] + step);
    if (next.x === original.x && next.y === original.y) return Promise.resolve(true);
    return onCommit({
      ...(next.x !== original.x ? { x: next.x } : {}),
      ...(next.y !== original.y ? { y: next.y } : {}),
    });
  });
  return (
    <button
      type="button"
      data-hd-cut-move
      data-hd-cut-shadow={shadow ? '' : undefined}
      aria-busy={busy}
      aria-disabled={readonly}
      aria-label={shadow ? t('Move {position}', { position: shadow }) : t('Move selected layer')}
      title={shadow}
      className={
        'absolute z-[2] touch-none cursor-move border-2 border-brand/70 bg-transparent focus-visible:outline focus-visible:outline-ring ' +
        (shadow ? 'border-dashed' : '')
      }
      style={{
        left: (moved?.x ?? x) * size[0],
        top: (moved?.y ?? y) * size[1],
        width: bounds[2],
        height: bounds[3],
      }}
      onPointerDown={(event) => {
        if (busy || event.button !== 0) return;
        const rect = event.currentTarget.closest('[data-osd-canvas]')?.getBoundingClientRect();
        if (!rect?.width || !rect.height) return;
        cancel.current?.();
        const startX = event.clientX;
        const startY = event.clientY;
        let last: { x: number; y: number } | undefined;
        cancel.current = capturePointerGesture({
          target: event.currentTarget,
          pointerId: event.pointerId,
          onMove: (event) => {
            const next = {
              x: cutCoordinate(x + (event.clientX - startX) / rect.width),
              y: cutCoordinate(y + (event.clientY - startY) / rect.height),
            };
            if (next.x === (last?.x ?? x) && next.y === (last?.y ?? y)) return;
            last = next;
            onMove(next.x, next.y);
          },
          onFinish: (cancelled) => {
            cancel.current = undefined;
            void onCommit(
              !cancelled && last && (last.x !== cutCoordinate(x) || last.y !== cutCoordinate(y))
                ? {
                    ...(last.x !== cutCoordinate(x) ? { x: last.x } : {}),
                    ...(last.y !== cutCoordinate(y) ? { y: last.y } : {}),
                  }
                : undefined,
            );
          },
        });
      }}
      onKeyDown={(event) => {
        if (
          readonly ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.nativeEvent.isComposing
        )
          return;
        const key = event.key;
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return;
        const step = event.shiftKey ? 0.025 : 0.005;
        event.preventDefault();
        event.stopPropagation();
        keyMove({
          axis: key === 'ArrowLeft' || key === 'ArrowRight' ? 'x' : 'y',
          step: key === 'ArrowRight' || key === 'ArrowDown' ? step : -step,
        });
      }}
    >
      {shadow && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-0 bottom-full whitespace-nowrap rounded-sm bg-background px-2 py-0.5 text-right text-[18px] font-medium text-foreground shadow-sm"
        >
          {shadow}
        </span>
      )}
    </button>
  );
}
