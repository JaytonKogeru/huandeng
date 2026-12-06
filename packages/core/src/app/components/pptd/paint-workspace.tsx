import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useHuandengLocale } from '@/lib/huandeng-locale';
import { decodePaintBytes, paintCanvasSize, paintFrameMessage } from './paint-frame';

const paintTheme = () => {
  const root = document.documentElement;
  const style = getComputedStyle(root);
  return {
    type: 'huandeng-paint:theme',
    appearance: root.dataset.hdAppearance,
    dark: root.classList.contains('dark'),
    colors: Object.fromEntries(
      [
        'background',
        'foreground',
        'muted',
        'muted-foreground',
        'border',
        'primary',
        'primary-foreground',
        'at-palette',
        'at-line',
        'at-accent',
      ].map((name) => [name, style.getPropertyValue('--' + name).trim()]),
    ),
  };
};

export interface PaintSession {
  deckId: string;
  pageId: string;
  pageRevision: string;
  reference: ArrayBuffer;
  markupNote?: string;
  size: readonly [number, number];
  artwork: { elementId: string; psd: string } | null;
}

export interface PaintSaveTarget {
  pageRevision: string;
  elementId?: string;
}

export function PaintWorkspace({
  session,
  onClose,
  onSave,
}: {
  session: PaintSession;
  onClose: () => void;
  onSave: (
    session: PaintSession,
    target: PaintSaveTarget,
    png: ArrayBuffer,
    psd: ArrayBuffer,
  ) => Promise<PaintSaveTarget>;
}) {
  const { locale } = useHuandengLocale();
  const zh = locale.startsWith('zh');
  const language = useRef(zh);
  language.current = zh;
  const title = zh ? '\u7ed8\u753b\u5de5\u4f5c\u533a' : 'Painting workspace';
  const frame = useRef<HTMLIFrameElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pendingRecovery = useRef<{ id: number; bytes: ArrayBuffer; timeout: number } | null>(null);
  const recoverySequence = useRef(0);
  const [recoveryFile, setRecoveryFile] = useState<File>();
  const [checkingRecovery, setCheckingRecovery] = useState(false);
  const [imported, setImported] = useState<{ bytes: ArrayBuffer; key: number }>();
  const [unsavedRecovery, setUnsavedRecovery] = useState(false);
  const save = useRef(onSave);
  save.current = onSave;
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState<boolean | null>(null);
  const [saved, setSaved] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [failure, setFailure] = useState<string>();
  const recovery = useRef<ArrayBuffer | null>(null);
  const targetRevision = useRef<PaintSaveTarget>({
    pageRevision: session.pageRevision,
    elementId: session.artwork?.elementId,
  });

  useEffect(() => {
    let opened = false;
    let active = true;
    const timer = window.setTimeout(() => {
      if (!opened)
        setFailure(
          language.current
            ? '\u753b\u677f\u52a0\u8f7d\u8d85\u65f6\u3002\u8bf7\u5173\u95ed\u540e\u91cd\u8bd5\u3002'
            : 'Painting tools did not load. Close and try again.',
        );
    }, 16000);
    const receive = async (event: MessageEvent) => {
      const target = frame.current?.contentWindow ?? null;
      const message = paintFrameMessage(event, target, location.origin);
      if (!target || !message) return;
      if (message.type === 'huandeng-paint:ready') {
        if (opened) return;
        opened = true;
        target.postMessage(paintTheme(), location.origin);
        const [width, height] = paintCanvasSize(session.size);
        const psd =
          imported?.bytes.slice(0) ??
          (session.artwork ? decodePaintBytes(session.artwork.psd) : undefined);
        const reference = session.reference.slice(0);
        const newLayerName =
          imported || session.markupNote === undefined
            ? undefined
            : language.current
              ? '\u6279\u6ce8\u7eed\u753b'
              : 'Markup continuation';
        target.postMessage(
          { type: 'huandeng-paint:open', width, height, psd, reference, newLayerName },
          location.origin,
          psd ? [psd, reference] : [reference],
        );
      } else if (message.type === 'huandeng-paint:recovery-validated') {
        const pending = pendingRecovery.current;
        if (!pending || pending.id !== message.id) return;
        window.clearTimeout(pending.timeout);
        pendingRecovery.current = null;
        setCheckingRecovery(false);
        if (message.error !== undefined) {
          setFailure(message.error);
          return;
        }
        recovery.current = null;
        setDirty(null);
        setSaved(false);
        setUnsavedRecovery(true);
        setImported((previous) => ({ bytes: pending.bytes, key: (previous?.key ?? 0) + 1 }));
      } else if (message.type === 'huandeng-paint:open-error') {
        setFailure(message.error);
      } else if (message.type === 'huandeng-paint:dirty') {
        if (opened) setDirty(message.dirty);
      } else if (opened && !inFlight.current && !pendingRecovery.current) {
        inFlight.current = true;
        setSaving(true);
        setDiscard(false);
        setFailure(undefined);
        recovery.current = message.psd;
        try {
          targetRevision.current = await save.current(
            session,
            targetRevision.current,
            message.png,
            message.psd,
          );
          if (!active) return;
          recovery.current = null;
          setUnsavedRecovery(false);
          setSaved(true);
          target.postMessage({ type: 'huandeng-paint:saved', ok: true }, location.origin);
        } catch (error) {
          if (!active) return;
          const detail = error instanceof Error ? error.message : String(error);
          setFailure(detail);
          target.postMessage(
            { type: 'huandeng-paint:saved', ok: false, error: detail },
            location.origin,
          );
        } finally {
          inFlight.current = false;
          if (active) setSaving(false);
        }
      }
    };
    const themeObserver = new MutationObserver(() => {
      if (opened) frame.current?.contentWindow?.postMessage(paintTheme(), location.origin);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-hd-appearance'],
    });
    window.addEventListener('message', receive);
    return () => {
      active = false;
      themeObserver.disconnect();
      window.clearTimeout(timer);
      if (pendingRecovery.current) window.clearTimeout(pendingRecovery.current.timeout);
      pendingRecovery.current = null;
      window.removeEventListener('message', receive);
    };
  }, [session, imported]);

  const downloadDraft = () => {
    if (!recovery.current) return;
    const url = URL.createObjectURL(
      new Blob([recovery.current], { type: 'image/vnd.adobe.photoshop' }),
    );
    const link = document.createElement('a');
    link.download = 'HUANDENG-painting-draft.psd';
    link.href = url;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const loadRecovery = async (file: File) => {
    setRecoveryFile(undefined);
    const target = frame.current?.contentWindow;
    if (!target || inFlight.current || checkingRecovery) return;
    if (!file.size || file.size > 16 * 1024 * 1024) {
      setFailure(zh ? '请选择不超过 16 MiB 的 PSD。' : 'Choose a PSD file up to 16 MiB.');
      return;
    }
    setFailure(undefined);
    setCheckingRecovery(true);
    try {
      const bytes = await file.arrayBuffer();
      if (target !== frame.current?.contentWindow) return;
      const id = ++recoverySequence.current;
      const timeout = window.setTimeout(() => {
        if (pendingRecovery.current?.id !== id) return;
        pendingRecovery.current = null;
        setCheckingRecovery(false);
        setFailure(
          zh ? '读取 PSD 草稿超时。请重试。' : 'Reading this PSD draft timed out. Try again.',
        );
      }, 15000);
      pendingRecovery.current = { id, bytes, timeout };
      target.postMessage(
        { type: 'huandeng-paint:validate-recovery', id, psd: bytes },
        location.origin,
      );
    } catch {
      pendingRecovery.current = null;
      setCheckingRecovery(false);
      setFailure(zh ? '读取 PSD 失败。' : 'Could not read this PSD.');
    }
  };

  const requestClose = () => {
    if (inFlight.current || checkingRecovery) return;
    if (dirty === false && !unsavedRecovery) onClose();
    else setDiscard(true);
  };
  const status = saving
    ? zh
      ? '\u6b63\u5728\u4fdd\u5b58'
      : 'Saving'
    : dirty || unsavedRecovery
      ? zh
        ? '\u753b\u7a3f\u6709\u672a\u4fdd\u5b58\u7684\u4fee\u6539'
        : 'Unsaved painting changes'
      : saved
        ? zh
          ? '\u753b\u7a3f\u5df2\u4fdd\u5b58'
          : 'Painting saved'
        : '';

  return (
    <section
      className="relative flex min-h-0 w-full flex-1 flex-col"
      aria-label={title}
      data-hd-inline-paint
    >
      <div className="hd-draw-toolbar relative z-10 flex items-center gap-2 border-b border-border px-3 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={saving || checkingRecovery}
            onClick={requestClose}
          >
            {zh ? '\u7f16\u8f91\u5bf9\u8c61' : 'Edit objects'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={saving || checkingRecovery || dirty === null}
            onClick={() => picker.current?.click()}
          >
            {zh ? '打开 PSD 草稿' : 'Open PSD draft'}
          </Button>
          <input
            ref={picker}
            type="file"
            accept=".psd,image/vnd.adobe.photoshop"
            hidden
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file) return;
              if (dirty || unsavedRecovery) setRecoveryFile(file);
              else void loadRecovery(file);
            }}
          />
          <span className="hd-draw-heading">{zh ? '\u7ed8\u56fe' : 'Drawing'}</span>
          <span role="status" className="truncate">
            {status}
          </span>
        </div>
      </div>
      {(checkingRecovery || recoveryFile) && (
        <div
          className="absolute inset-x-0 bottom-0 top-10 z-20 flex items-start justify-start bg-background/45 p-3"
          role={recoveryFile ? 'alertdialog' : 'status'}
          {...(recoveryFile ? { 'aria-label': zh ? 'PSD 草稿' : 'PSD draft' } : {})}
        >
          <div className="flex max-w-full flex-wrap items-center gap-2 rounded-md border bg-background p-2 text-sm shadow-sm">
            {checkingRecovery
              ? zh
                ? '正在读取 PSD 草稿…'
                : 'Reading PSD draft…'
              : recoveryFile && (
                  <>
                    <span>
                      {zh
                        ? '打开 PSD 草稿将替换当前尚未保存的绘画。'
                        : 'Opening this PSD draft will replace the current unsaved painting.'}
                    </span>
                    <Button size="sm" variant="ghost" onClick={() => setRecoveryFile(undefined)}>
                      {zh ? '取消' : 'Cancel'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void loadRecovery(recoveryFile)}
                    >
                      {zh ? '替换并打开' : 'Replace and open'}
                    </Button>
                  </>
                )}
          </div>
        </div>
      )}
      <div className="absolute left-3 top-12 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-2 pointer-events-none">
        {discard && (
          <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-md border bg-background p-2 text-sm shadow-sm">
            <span>
              {zh
                ? '\u653e\u5f03\u8fd9\u6b21\u672a\u4fdd\u5b58\u7684\u7ed8\u753b\uff1f'
                : 'Discard any unsaved painting changes?'}
            </span>
            <Button size="sm" variant="ghost" onClick={() => setDiscard(false)}>
              {zh ? '\u7ee7\u7eed\u753b' : 'Keep painting'}
            </Button>
            <Button size="sm" variant="outline" onClick={onClose}>
              {zh ? '\u653e\u5f03\u5e76\u8fd4\u56de' : 'Discard and return'}
            </Button>
          </div>
        )}
        {failure && (
          <div
            role="alert"
            className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-md border bg-background p-2 text-sm text-destructive shadow-sm"
          >
            <span>{failure}</span>
            {recovery.current && (
              <Button size="sm" variant="outline" onClick={downloadDraft}>
                {zh ? '\u4e0b\u8f7d PSD \u8349\u7a3f' : 'Download PSD draft'}
              </Button>
            )}
          </div>
        )}
        {session.markupNote !== undefined && (
          <aside
            aria-label={zh ? '\u7ed8\u753b\u6279\u6ce8\u53c2\u8003' : 'Painting markup guide'}
            className="pointer-events-auto max-h-24 max-w-full overflow-auto whitespace-pre-wrap break-words rounded-md bg-background/95 p-2 text-xs shadow-sm"
          >
            {session.markupNote ||
              (zh
                ? '\u6309\u9875\u4e0a\u8349\u56fe\u7eed\u753b\uff0c\u53c2\u8003\u7ebf\u4e0d\u5bfc\u51fa\u3002'
                : 'Follow the sketch on the slide. Guide marks do not export.')}
          </aside>
        )}
      </div>
      <iframe
        key={imported?.key ?? 0}
        ref={frame}
        inert={checkingRecovery || !!recoveryFile}
        src="/paint/"
        title={title}
        className="min-h-0 w-full flex-1 border-0"
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin"
      />
    </section>
  );
}
