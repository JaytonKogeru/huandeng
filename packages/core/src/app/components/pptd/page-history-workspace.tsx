import { ArrowDown, ArrowUp, BookmarkPlus, Check, History, Loader2, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { desktopHost } from '@/lib/huandeng-desktop';
import { getUiLocale, uiText as t, useHuandengLocale } from '@/lib/huandeng-locale';
import type { PptdBackend } from '@/lib/pptd-backend';
import { projectSlideTitle } from '@/lib/pptd-project-source';
import { cn } from '@/lib/utils';
import type { PageSnapshot, PageVersionSnapshot, PageVersionSummary } from '../../../pptd/types';
import { SlideCanvas } from '../slide-canvas';
import { Button } from '../ui/button';
import { DialogClose } from '../ui/dialog';
import { Input } from '../ui/input';
import { PptdPageRenderer, type PptdTheme } from './renderer';

function actorLabel(actor: string): string {
  if (actor.startsWith('huandeng-ui:') || actor.startsWith('huanding-ui:')) return t('编辑器');
  if (actor === 'external') return t('外部文件修改');
  return actor;
}

function versionLabel(version: PageVersionSummary): string {
  if (version.kind === 'checkpoint') return version.summary;
  if (version.kind === 'initial') return t('初始记录');
  if (version.kind === 'external') return t('外部文件更新');
  if (version.kind === 'restore') return t('恢复历史版本');
  const labels: Record<string, string> = {
    'element.patch': '修改对象内容或样式',
    'element.add': '添加对象',
    'element.remove': '删除对象',
    'element.reorder': '调整图层',
    'page.notes.set': '修改演讲备注',
    'metadata.patch': '更新页面意图或布局关联',
    'history.revert': '撤销操作',
    'recipe.apply': '调整快速布局',
    'recipe.reset': '重置快速布局',
    'page.add': '新增页面',
    'page.duplicate': '复制页面',
    'page.restore': '恢复已移除的页面',
    'page.remove': '移除页面',
    'page.move': '调整页序',
    'page.relink': '更新页面文件位置',
  };
  return [
    ...new Set(version.summary.split(', ').map((item) => (labels[item] ? t(labels[item]) : item))),
  ].join(' · ');
}

export function PageHistoryWorkspace({
  page,
  backend,
  theme,
  disabled,
  projectReadonly = false,
  pinned = false,
  initialVersionId,
  inDialog = false,
  checkpointRefresh = 0,
  onBack,
  onBusyChange,
  onCompositionChange,
  onRestore,
  onRecord,
}: {
  page: PageSnapshot;
  backend: PptdBackend;
  theme: PptdTheme;
  disabled: boolean;
  projectReadonly?: boolean;
  pinned?: boolean;
  initialVersionId?: string;
  inDialog?: boolean;
  checkpointRefresh?: number;
  onBack: () => void;
  onBusyChange: (busy: boolean) => void;
  onCompositionChange?: (composing: boolean) => void;
  onRestore: (versionId: string) => Promise<unknown>;
  onRecord: (label: string) => Promise<unknown>;
}) {
  useHuandengLocale();
  const [historyList, setHistoryList] = useState<{
    view: 'checkpoints' | 'operations';
    items: PageVersionSummary[];
  }>({ view: 'checkpoints', items: [] });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<PageVersionSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [checkpointFailures, setCheckpointFailures] = useState<
    { versionId: string; message: string }[]
  >([]);
  const compositionOwner = useRef<typeof onCompositionChange>(undefined);
  const releaseComposition = useCallback(() => {
    const owner = compositionOwner.current;
    compositionOwner.current = undefined;
    owner?.(false);
  }, []);
  useEffect(() => releaseComposition, [releaseComposition]);
  useEffect(() => {
    if (disabled || pinned || projectReadonly) releaseComposition();
  }, [disabled, pinned, projectReadonly, releaseComposition]);
  const [view, setView] = useState<'checkpoints' | 'operations'>('checkpoints');
  const [label, setLabel] = useState('');
  const [recording, setRecording] = useState(false);
  const mutationActive = useRef(false);
  const [refresh, setRefresh] = useState(0);
  const versions = historyList.view === view ? historyList.items : [];
  const selectedIndex = versions.findIndex((item) => item.versionId === selectedId);
  const selected = versions[selectedIndex];
  const mutationBlocked = disabled || pinned || projectReadonly;

  useEffect(() => {
    if (!recording && !restoring) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    const unsubscribe = desktopHost()?.onBeforeLeave(async () => {
      throw new Error('页面版本操作仍在进行，请等待保存或恢复完成后再离开。');
    });
    return () => {
      window.removeEventListener('beforeunload', warn);
      unsubscribe?.();
    };
  }, [recording, restoring]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Page and Frame changes invalidate the version list, including external edits.
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const load =
      view === 'checkpoints'
        ? backend.checkpointDiagnostics(page.pageId)
        : backend.pageHistory(page.pageId, view).then((versions) => ({ versions, failures: [] }));
    void load
      .then(({ versions: items, failures }) => {
        if (!active) return;
        setCheckpointFailures(failures);
        setHistoryList({ view, items });
        setSelectedId((current) => {
          const preferred = current ?? (view === 'checkpoints' ? initialVersionId : undefined);
          return (
            items.find((item) => item.versionId === preferred)?.versionId ??
            items[0]?.versionId ??
            null
          );
        });
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    backend,
    page.pageId,
    page.pageRevision,
    page.metadata,
    view,
    refresh,
    checkpointRefresh,
    initialVersionId,
  ]);

  useEffect(() => {
    if (!selectedId) {
      setPreview(null);
      setPreviewLoading(false);
      return;
    }
    let active = true;
    setPreview(null);
    setPreviewLoading(true);
    setError(null);
    void backend
      .pageVersion(page.pageId, selectedId)
      .then((result) => {
        if (active) setPreview(result);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [backend, page.pageId, selectedId]);

  const previewReady =
    !loading &&
    !previewLoading &&
    selected &&
    preview?.version.versionId === selectedId &&
    preview.page.pageId === page.pageId;
  const restore = async () => {
    if (
      mutationBlocked ||
      mutationActive.current ||
      !selectedId ||
      !previewReady ||
      selected?.current
    )
      return;
    mutationActive.current = true;
    onBusyChange(true);
    setRestoring(true);
    setError(null);
    setMessage(null);
    try {
      await onRestore(selectedId);
      const items = await backend.pageHistory(page.pageId, view);
      setHistoryList({ view, items });
      setSelectedId(items[0]?.versionId ?? null);
      setMessage(
        `已恢复 ${page.shortCode ?? page.metadata.label ?? '这页'} 的工作稿。需要保留本轮成果时，再记录一个命名版本。`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      mutationActive.current = false;
      onBusyChange(false);
      setRestoring(false);
    }
  };

  const recordVersion = async () => {
    if (mutationBlocked || mutationActive.current || !label.trim()) return;
    mutationActive.current = true;
    onBusyChange(true);
    setRecording(true);
    setError(null);
    try {
      await onRecord(label.trim());
      setLabel('');
      setView('checkpoints');
      setSelectedId(null);
      setRefresh((value) => value + 1);
      setMessage('已记录页面版本，并归档引用的本地素材。');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      mutationActive.current = false;
      onBusyChange(false);
      setRecording(false);
    }
  };

  return (
    <section
      className="hd-history-workspace flex min-h-0 min-w-0 flex-1 flex-col bg-background"
      data-hd-page-history={page.pageId}
      data-hd-focus-region="history"
      tabIndex={-1}
    >
      <header className="shrink-0 border-b border-border px-5 py-4">
        <h2
          className="flex items-center gap-2"
          title={t('永久 ID：{value0}{value1}', {
            value0: page.pageId,
            value1: page.metadata.label
              ? t('\n旧编号：{value0}', { value0: page.metadata.label })
              : '',
          })}
        >
          <History className="size-4" />
          {page.shortCode ?? page.metadata.label ?? t('页面')}
          {t(' · 页面版本')} · {projectSlideTitle(page)}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {t(
            pinned
              ? 'Main Slide history · This pinned occurrence stays read-only.'
              : projectReadonly
                ? 'This project is read-only. You can still view its source history.'
                : inDialog
                  ? 'Restoring updates this source slide and its live references. Pinned references stay unchanged.'
                  : 'History of the selected Main Slide. Restoring changes only this Slide.',
          )}
        </p>
      </header>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-5 py-3">
        <Button
          size="sm"
          variant={view === 'checkpoints' ? 'secondary' : 'ghost'}
          disabled={recording || restoring}
          onClick={() => {
            setView('checkpoints');
            setSelectedId(null);
          }}
        >
          {t('已记录版本')}
        </Button>
        <Button
          size="sm"
          variant={view === 'operations' ? 'secondary' : 'ghost'}
          disabled={recording || restoring}
          onClick={() => {
            setView('operations');
            setSelectedId(null);
          }}
        >
          {t('操作记录')}
        </Button>
        <Input
          aria-label={t('页面版本名称')}
          placeholder={t('版本名称，例如：图表完成 / 组会定稿')}
          value={label}
          disabled={mutationBlocked || recording || restoring}
          maxLength={200}
          onCompositionStart={() => {
            compositionOwner.current = onCompositionChange;
            onCompositionChange?.(true);
          }}
          onCompositionEnd={releaseComposition}
          onBlur={releaseComposition}
          onChange={(event) => setLabel(event.target.value)}
          className="ml-auto h-8 max-w-sm text-xs"
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void recordVersion();
            }
          }}
        />
        <Button
          size="sm"
          disabled={mutationBlocked || recording || restoring || !label.trim()}
          onClick={() => void recordVersion()}
        >
          <BookmarkPlus />
          {recording ? t('记录中…') : t(inDialog ? 'Record source version' : '记录页面版本')}
        </Button>
      </div>
      {view === 'checkpoints' && checkpointFailures.length > 0 && (
        <details className="shrink-0 border-b border-warning/40 px-5 py-2 text-xs" role="alert">
          <summary>
            {t('Some saved versions could not be read. Healthy versions remain available.')} (
            {checkpointFailures.length})
          </summary>
          <ul>
            {checkpointFailures.map((failure) => (
              <li key={failure.versionId}>
                {failure.versionId}: {failure.message}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="flex min-h-0 flex-1">
        <div className="flex w-56 shrink-0 flex-col border-r border-border bg-sidebar/50">
          <div className="flex h-10 shrink-0 items-center gap-1 border-b px-3">
            <span className="mr-auto text-[11px] text-muted-foreground">
              {t('{value0} {value1} · 新 → 旧', {
                value0: versions.length,
                value1: view === 'checkpoints' ? t('个版本') : t('条操作'),
              })}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('查看较新版本')}
              disabled={recording || restoring || selectedIndex <= 0}
              onClick={() => setSelectedId(versions[selectedIndex - 1].versionId)}
            >
              <ArrowUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('查看较早版本')}
              disabled={
                recording || restoring || selectedIndex < 0 || selectedIndex >= versions.length - 1
              }
              onClick={() => setSelectedId(versions[selectedIndex + 1].versionId)}
            >
              <ArrowDown />
            </Button>
          </div>
          <section
            className="min-h-0 flex-1 space-y-1 overflow-auto p-2"
            aria-label={t('页面版本列表')}
          >
            {loading && !versions.length ? (
              <p className="p-3 text-xs text-muted-foreground">{t('正在读取历史…')}</p>
            ) : !versions.length ? (
              <p className="p-3 text-xs text-muted-foreground">
                {view === 'checkpoints'
                  ? t('尚未记录命名版本。日常修改会自动保存；完成一轮修改后，在上方命名并记录。')
                  : t('尚无操作记录。')}
              </p>
            ) : (
              versions.map((version) => (
                <button
                  type="button"
                  key={version.versionId}
                  disabled={recording || restoring}
                  data-hd-version={version.versionId}
                  data-hd-version-current={version.current}
                  aria-pressed={selectedId === version.versionId}
                  className={cn(
                    'block w-full space-y-2 rounded-md border p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-brand/50',
                    selectedId === version.versionId
                      ? 'border-brand/40 bg-brand-soft'
                      : 'border-transparent hover:bg-muted',
                  )}
                  onClick={() => {
                    setSelectedId(version.versionId);
                    setMessage(null);
                  }}
                >
                  <div className="flex items-start gap-1.5">
                    <span className="min-w-0 flex-1 text-xs leading-relaxed">
                      {versionLabel(version)}
                    </span>
                    {version.current && (
                      <span className="flex shrink-0 items-center gap-0.5 text-[10px] text-brand">
                        <Check className="size-3" />
                        {t('当前')}
                      </span>
                    )}
                  </div>
                  <div className="space-y-1 text-[10px] leading-relaxed text-muted-foreground">
                    <p>{new Date(version.createdAt).toLocaleString(getUiLocale())}</p>
                    <p className="truncate" title={version.actor}>
                      {actorLabel(version.actor)}
                      {version.kind === 'initial' && t(' · 初始记录')}
                      {version.kind === 'restore' && t(' · 版本恢复')}
                    </p>
                    <p className="truncate font-mono" title={version.versionId}>
                      {version.versionId.split(':').at(-1)?.slice(0, 8)}
                    </p>
                  </div>
                </button>
              ))
            )}
          </section>
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-10 shrink-0 items-center border-b px-4 text-[11px] text-muted-foreground">
            <span className="truncate font-mono">{page.path}</span>
            <span className="ml-auto shrink-0 pl-3">{t('只读预览')}</span>
          </div>
          <div className="relative min-h-0 flex-1 bg-canvas p-5" data-hd-history-preview>
            {previewLoading ? (
              <div className="grid h-full place-items-center text-muted-foreground">
                <Loader2 className="size-5 animate-spin" />
              </div>
            ) : previewReady && preview ? (
              <SlideCanvas width={preview.size[0]} height={preview.size[1]} flat freezeMotion>
                <PptdPageRenderer
                  page={preview.page}
                  size={preview.size}
                  theme={(preview.theme ?? theme) as PptdTheme}
                />
              </SlideCanvas>
            ) : (
              <p className="grid h-full place-items-center text-sm text-muted-foreground">
                {t('选择左侧的版本')}
              </p>
            )}
          </div>
          {previewReady && preview?.page.data.notes && (
            <details className="shrink-0 border-t px-4 py-3 text-xs">
              <summary className="cursor-pointer text-muted-foreground">
                {t('该版本的演讲备注')}
              </summary>
              <p className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap leading-relaxed">
                {preview.page.data.notes}
              </p>
            </details>
          )}
          <p className="shrink-0 border-t px-4 py-2 text-[10px] leading-relaxed text-muted-foreground">
            {preview?.assets === 'archived'
              ? t(
                  inDialog
                    ? 'A named version includes its source slide, Story and archived assets.'
                    : '命名版本随项目保存，包含页面、故事与归档素材。恢复只更新这一页。',
                )
              : t('操作记录用于撤销和恢复工作稿；旧操作预览使用当前项目素材。')}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-3 border-t px-5 py-4">
        <div className="min-w-0 flex-1 text-xs leading-relaxed">
          {error ? (
            <p role="alert" className="text-destructive">
              {t(error)}
            </p>
          ) : message ? (
            <p role="status" className="text-brand">
              {t(message)}
            </p>
          ) : (
            !pinned &&
            !projectReadonly && (
              <p className="text-muted-foreground">
                {selected?.current
                  ? t('这个版本与当前工作稿一致。')
                  : t('可将选中版本恢复到当前工作稿。')}
              </p>
            )
          )}
        </div>
        {inDialog ? (
          <DialogClose render={<Button variant="outline" disabled={recording || restoring} />}>
            {t('关闭')}
          </DialogClose>
        ) : (
          <Button variant="outline" disabled={recording || restoring} onClick={onBack}>
            {t('返回编辑')}
          </Button>
        )}
        <Button
          data-hd-restore-version
          disabled={
            mutationBlocked ||
            recording ||
            restoring ||
            !previewReady ||
            !selected ||
            selected.current
          }
          onClick={() => void restore()}
        >
          {restoring ? <Loader2 className="animate-spin" /> : <RotateCcw />}
          {restoring
            ? t('正在恢复…')
            : t(inDialog ? 'Restore source slide' : '将此版本恢复为当前页')}
        </Button>
      </div>
    </section>
  );
}
