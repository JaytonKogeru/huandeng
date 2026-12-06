import { type RefObject, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useHuandengLocale } from '@/lib/huandeng-locale';
import {
  type PaintCommand,
  type PaintCommandHandler,
  type PaintCommandResult,
  validatePaintCommand,
} from '../../../pptd/paint-commands';
import {
  decodePaintBytes,
  paintCanvasSize,
  paintFrameMessage,
  paintSaveWasRejected,
} from './paint-frame';

const downloadPSD = (bytes: ArrayBuffer) => {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/vnd.adobe.photoshop' }));
  const link = document.createElement('a');
  link.download = 'HUANDENG-painting-draft.psd';
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
};

const paintTheme = (locale: string) => {
  const root = document.documentElement;
  const style = getComputedStyle(root);
  return {
    type: 'huandeng-paint:theme',
    locale,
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
  operationId?: string;
}

export function PaintWorkspace({
  session,
  onClose,
  onSave,
  commandRef,
}: {
  session: PaintSession;
  onClose: () => void;
  commandRef?: RefObject<PaintCommandHandler | null>;
  onSave: (
    session: PaintSession,
    target: PaintSaveTarget,
    png: ArrayBuffer,
    psd: ArrayBuffer,
    requestId: string,
  ) => Promise<PaintSaveTarget>;
}) {
  const { locale } = useHuandengLocale();
  const zh = locale.startsWith('zh');
  const language = useRef(zh);
  language.current = zh;
  const hostLocale = useRef(locale);
  hostLocale.current = locale;
  const title = zh ? '\u7ed8\u753b\u5de5\u4f5c\u533a' : 'Painting workspace';
  const frame = useRef<HTMLIFrameElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pendingRecovery = useRef<{ id: number; bytes: ArrayBuffer; timeout: number } | null>(null);
  const recoverySequence = useRef(0);
  const pendingSnapshot = useRef<{ id: number; timeout: number } | null>(null);
  const [exportingDraft, setExportingDraft] = useState(false);
  const [recoveryFile, setRecoveryFile] = useState<File>();
  const [checkingRecovery, setCheckingRecovery] = useState(false);
  const checkingRecoveryRef = useRef(false);
  const [imported, setImported] = useState<{ bytes: ArrayBuffer; key: number }>();
  const [unsavedRecovery, setUnsavedRecovery] = useState(false);
  const save = useRef(onSave);
  save.current = onSave;
  const inFlight = useRef(false);
  const attempt = useRef<{
    id: string;
    target: PaintSaveTarget;
    png: ArrayBuffer;
    psd: ArrayBuffer;
    result?: PaintSaveTarget;
    ambiguous?: boolean;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [commandRunning, setCommandRunning] = useState(false);
  const commandActive = useRef(false);
  const pendingCommand = useRef<{
    id: string;
    timeout: number;
    resolve: (result: PaintCommandResult) => void;
    reject: (error: Error) => void;
  } | null>(null);
  const [dirty, setDirty] = useState<boolean | null>(null);
  const [saved, setSaved] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [saveFailure, setSaveFailure] = useState<'rejected' | 'unknown'>();
  const targetRevision = useRef<PaintSaveTarget>({
    pageRevision: session.pageRevision,
    elementId: session.artwork?.elementId,
  });

  useImperativeHandle(
    commandRef,
    () => async (raw: PaintCommand) => {
      const command = validatePaintCommand(raw);
      const target = frame.current?.contentWindow;
      if (!target || dirty === null)
        throw Object.assign(new Error('Painting tools are not initialized.'), {
          code: 'NOT_READY',
        });
      if (
        commandActive.current ||
        inFlight.current ||
        checkingRecoveryRef.current ||
        pendingSnapshot.current
      )
        throw Object.assign(new Error('Painting is busy.'), { code: 'BUSY' });
      if (command.op === 'close' && unsavedRecovery && command.discard !== true)
        throw Object.assign(
          new Error('Save the recovered painting or explicitly discard it before closing.'),
          { code: 'UNSAVED_CHANGES' },
        );
      commandActive.current = true;
      setCommandRunning(true);
      try {
        const result = await new Promise<PaintCommandResult>((resolve, reject) => {
          const id = crypto.randomUUID();
          const timeout = window.setTimeout(() => {
            if (pendingCommand.current?.id !== id) return;
            pendingCommand.current = null;
            reject(
              Object.assign(
                new Error('Paint command result is unknown. Read state before another mutation.'),
                { code: 'RESULT_UNKNOWN' },
              ),
            );
          }, 90000);
          pendingCommand.current = { id, timeout, resolve, reject };
          target.postMessage({ type: 'huandeng-paint:command', id, command }, location.origin);
        });
        const resolved = {
          ...result,
          pageId: session.pageId,
          pageRevision: targetRevision.current.pageRevision,
          ...(command.op === 'save' ? { savedTarget: { ...targetRevision.current } } : {}),
        };
        if (command.op === 'import.psd') {
          setUnsavedRecovery(true);
          setSaved(false);
        }
        if (result.closed) onClose();
        return resolved;
      } finally {
        commandActive.current = false;
        setCommandRunning(false);
      }
    },
    [session, dirty, unsavedRecovery, onClose],
  );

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
      if (message.type === 'huandeng-paint:command-result') {
        const pending = pendingCommand.current;
        if (!pending || pending.id !== message.id) return;
        window.clearTimeout(pending.timeout);
        pendingCommand.current = null;
        if (message.error !== undefined)
          pending.reject(Object.assign(new Error(message.error), { code: message.code }));
        else pending.resolve(message.result);
      } else if (message.type === 'huandeng-paint:ready') {
        if (opened) return;
        opened = true;
        target.postMessage(paintTheme(hostLocale.current), location.origin);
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
      } else if (message.type === 'huandeng-paint:snapshot-result') {
        const pending = pendingSnapshot.current;
        if (!pending || pending.id !== message.id) return;
        window.clearTimeout(pending.timeout);
        pendingSnapshot.current = null;
        setExportingDraft(false);
        if (message.error !== undefined) setFailure(message.error);
        else downloadPSD(message.psd);
      } else if (message.type === 'huandeng-paint:recovery-validated') {
        const pending = pendingRecovery.current;
        if (!pending || pending.id !== message.id) return;
        window.clearTimeout(pending.timeout);
        pendingRecovery.current = null;
        checkingRecoveryRef.current = false;
        setCheckingRecovery(false);
        if (message.error !== undefined) {
          setFailure(message.error);
          return;
        }
        attempt.current = null;
        setSaveFailure(undefined);
        setDirty(null);
        setSaved(false);
        setUnsavedRecovery(true);
        setImported((previous) => ({ bytes: pending.bytes, key: (previous?.key ?? 0) + 1 }));
      } else if (message.type === 'huandeng-paint:open-error') {
        setFailure(message.error);
      } else if (message.type === 'huandeng-paint:dirty') {
        if (opened) setDirty(message.dirty);
      } else if (message.type === 'huandeng-paint:save' && opened) {
        if (checkingRecoveryRef.current) {
          target.postMessage(
            {
              type: 'huandeng-paint:saved',
              id: message.id,
              ok: false,
              rejected: true,
              error: 'Wait for PSD recovery to finish before saving.',
            },
            location.origin,
          );
          return;
        }
        if (attempt.current?.id === message.id && attempt.current.result) {
          target.postMessage(
            { type: 'huandeng-paint:saved', id: message.id, ok: true },
            location.origin,
          );
          return;
        }
        if (inFlight.current) return;
        if (attempt.current && !attempt.current.result && attempt.current.id !== message.id) {
          target.postMessage(
            {
              type: 'huandeng-paint:saved',
              id: message.id,
              ok: false,
              error: 'Confirm the previous save before saving newer artwork.',
            },
            location.origin,
          );
          return;
        }
        if (attempt.current?.id !== message.id) {
          attempt.current = {
            id: message.id,
            target: { ...targetRevision.current },
            png: message.png,
            psd: message.psd,
          };
        }
        const current = attempt.current;
        if (!current) return;
        inFlight.current = true;
        setSaving(true);
        setDiscard(false);
        setFailure(undefined);
        setSaveFailure(undefined);
        try {
          current.result = await save.current(
            session,
            current.target,
            current.png,
            current.psd,
            current.id,
          );
          targetRevision.current = current.result;
          if (!active) return;
          setSaveFailure(undefined);
          setUnsavedRecovery(false);
          setSaved(true);
          target.postMessage(
            { type: 'huandeng-paint:saved', id: current.id, ok: true },
            location.origin,
          );
        } catch (error) {
          if (!active) return;
          const detail = error instanceof Error ? error.message : String(error);
          const rejected = paintSaveWasRejected(error, current.ambiguous);
          if (rejected) attempt.current = null;
          else current.ambiguous = true;
          setSaveFailure(rejected ? 'rejected' : 'unknown');
          setFailure(detail);
          target.postMessage(
            { type: 'huandeng-paint:saved', id: current.id, ok: false, rejected, error: detail },
            location.origin,
          );
        } finally {
          inFlight.current = false;
          if (active) setSaving(false);
        }
      }
    };
    const themeObserver = new MutationObserver(() => {
      if (opened)
        frame.current?.contentWindow?.postMessage(paintTheme(hostLocale.current), location.origin);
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
      if (pendingSnapshot.current) window.clearTimeout(pendingSnapshot.current.timeout);
      pendingSnapshot.current = null;
      if (pendingCommand.current) {
        window.clearTimeout(pendingCommand.current.timeout);
        pendingCommand.current.reject(
          Object.assign(new Error('Painting workspace was replaced or closed.'), {
            code: 'RESULT_UNKNOWN',
          }),
        );
        pendingCommand.current = null;
      }
      checkingRecoveryRef.current = false;
      window.removeEventListener('message', receive);
    };
  }, [session, imported]);

  useEffect(() => {
    frame.current?.contentWindow?.postMessage(paintTheme(locale), location.origin);
  }, [locale]);

  const downloadDraft = () => {
    const target = frame.current?.contentWindow;
    if (!target || pendingSnapshot.current || checkingRecoveryRef.current) return;
    const id = ++recoverySequence.current;
    const timeout = window.setTimeout(() => {
      if (pendingSnapshot.current?.id !== id) return;
      pendingSnapshot.current = null;
      setExportingDraft(false);
      setFailure(
        zh ? '导出当前 PSD 超时。请重试。' : 'Exporting the current PSD timed out. Try again.',
      );
    }, 15000);
    pendingSnapshot.current = { id, timeout };
    setExportingDraft(true);
    target.postMessage({ type: 'huandeng-paint:snapshot', id }, location.origin);
  };

  const retrySave = () => {
    const current = attempt.current;
    if (!current || current.result || inFlight.current) return;
    frame.current?.contentWindow?.postMessage(
      { type: 'huandeng-paint:retry-save', id: current.id },
      location.origin,
    );
  };

  const loadRecovery = async (file: File) => {
    setRecoveryFile(undefined);
    const target = frame.current?.contentWindow;
    if (!target || inFlight.current || checkingRecoveryRef.current || pendingSnapshot.current)
      return;
    if (attempt.current && !attempt.current.result) {
      setFailure(
        zh
          ? '请先确认上次保存。下载 PSD 可保留当前画稿。'
          : 'Confirm the previous save first. Download PSD keeps the current painting.',
      );
      return;
    }
    if (!file.size || file.size > 16 * 1024 * 1024) {
      setFailure(zh ? '请选择不超过 16 MiB 的 PSD。' : 'Choose a PSD file up to 16 MiB.');
      return;
    }
    setFailure(undefined);
    checkingRecoveryRef.current = true;
    setCheckingRecovery(true);
    try {
      const bytes = await file.arrayBuffer();
      if (target !== frame.current?.contentWindow) {
        checkingRecoveryRef.current = false;
        setCheckingRecovery(false);
        return;
      }
      const id = ++recoverySequence.current;
      const timeout = window.setTimeout(() => {
        if (pendingRecovery.current?.id !== id) return;
        pendingRecovery.current = null;
        checkingRecoveryRef.current = false;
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
      checkingRecoveryRef.current = false;
      setCheckingRecovery(false);
      setFailure(zh ? '读取 PSD 失败。' : 'Could not read this PSD.');
    }
  };

  const requestClose = () => {
    if (
      commandActive.current ||
      inFlight.current ||
      checkingRecoveryRef.current ||
      pendingSnapshot.current
    )
      return;
    if (dirty === false && !unsavedRecovery && (!attempt.current || attempt.current.result))
      onClose();
    else setDiscard(true);
  };
  const status = saving
    ? zh
      ? '\u6b63\u5728\u4fdd\u5b58'
      : 'Saving'
    : saveFailure === 'unknown'
      ? zh
        ? '上次保存尚未确认'
        : 'Previous save is unconfirmed'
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
            disabled={commandRunning || saving || checkingRecovery || exportingDraft}
            onClick={requestClose}
          >
            {zh ? '\u7f16\u8f91\u5bf9\u8c61' : 'Edit objects'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={
              commandRunning ||
              saving ||
              checkingRecovery ||
              exportingDraft ||
              dirty === null ||
              saveFailure === 'unknown'
            }
            onClick={() => picker.current?.click()}
          >
            {zh ? '打开 PSD 草稿' : 'Open PSD draft'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={commandRunning || checkingRecovery || exportingDraft || dirty === null}
            onClick={downloadDraft}
          >
            {exportingDraft
              ? zh
                ? '正在导出 PSD…'
                : 'Exporting PSD…'
              : zh
                ? '下载 PSD 草稿'
                : 'Download PSD draft'}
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
              {saveFailure === 'unknown'
                ? zh
                  ? '上次保存可能已写入幻灯。返回前请下载当前 PSD；重新打开绘画后可恢复。仍要放弃当前画稿并返回？'
                  : 'The previous save may already be on the slide. Download the current PSD before returning; reopen Paint to restore it. Discard the current painting and return?'
                : zh
                  ? '\u653e\u5f03\u8fd9\u6b21\u672a\u4fdd\u5b58\u7684\u7ed8\u753b\uff1f'
                  : 'Discard any unsaved painting changes?'}
            </span>
            <Button size="sm" variant="ghost" onClick={() => setDiscard(false)}>
              {zh ? '\u7ee7\u7eed\u753b' : 'Keep painting'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={commandRunning || saving || checkingRecovery || exportingDraft}
              onClick={() => {
                if (
                  !commandActive.current &&
                  !inFlight.current &&
                  !checkingRecoveryRef.current &&
                  !pendingSnapshot.current
                )
                  onClose();
              }}
            >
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
            {saveFailure && (
              <span className="max-w-xl">
                {saveFailure === 'unknown'
                  ? zh
                    ? '上次保存结果尚未确认。可重试确认；下载 PSD 会保留当前最新画稿。确认前不能替换画稿。'
                    : 'The previous save is unconfirmed. Retry to check it; Download PSD keeps the latest painting. Confirm the save before replacing the painting.'
                  : zh
                    ? '保存被拒绝，当前画稿仍在。如幻灯已更改，请下载 PSD，返回对象编辑并重新打开绘画，再导入草稿。'
                    : 'Save was rejected; your painting is still here. If the slide changed, download PSD, return to objects, reopen Paint, then import the draft.'}
              </span>
            )}
            {saveFailure === 'unknown' && (
              <Button
                size="sm"
                variant="outline"
                disabled={commandRunning || saving || exportingDraft}
                onClick={retrySave}
              >
                {zh ? '确认上次保存' : 'Retry previous save'}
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
        inert={commandRunning || checkingRecovery || !!recoveryFile}
        src="/paint/"
        title={title}
        className="min-h-0 w-full flex-1 border-0"
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin"
      />
    </section>
  );
}
