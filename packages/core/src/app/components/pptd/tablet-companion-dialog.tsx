import { useEffect, useRef, useState } from 'react';
import { useHuandengLocale } from '@/lib/huandeng-locale';
import type { PptdBackend, TabletCompanionState } from '@/lib/pptd-backend';
import type { RenderScope } from '../../../pptd/render-scope';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  backend: PptdBackend;
  scope?: RenderScope;
  pageLabel?: string;
};
export function TabletCompanionDialog({ open, onOpenChange, backend, scope, pageLabel }: Props) {
  const { t } = useHuandengLocale();
  const [status, setStatus] = useState<TabletCompanionState>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const requestSequence = useRef(0);
  const mutating = useRef(false);
  useEffect(() => {
    if (!open) {
      setStatus(undefined);
      setFailure('');
      return;
    }
    let active = true;
    let polling = false;
    const refresh = () => {
      if (mutating.current || polling) return;
      polling = true;
      const request = ++requestSequence.current;
      void backend
        .tabletCompanion('status')
        .then(
          (next) => {
            if (active && request === requestSequence.current) {
              setFailure('');
              setStatus((old) =>
                next.running &&
                old &&
                next.origin === old.origin &&
                next.pageId === old.pageId &&
                next.mode === old.mode
                  ? { ...next, code: old.code, expiresAt: old.expiresAt }
                  : next,
              );
            }
          },
          (error: unknown) => {
            if (active && request === requestSequence.current)
              setFailure(error instanceof Error ? error.message : String(error));
          },
        )
        .finally(() => {
          polling = false;
        });
    };
    refresh();
    const poll = setInterval(refresh, 2000);
    return () => {
      active = false;
      requestSequence.current++;
      clearInterval(poll);
    };
  }, [open, backend]);
  const perform = async (action: 'start' | 'invite' | 'stop', mode?: 'local' | 'private') => {
    const request = ++requestSequence.current;
    mutating.current = true;
    setBusy(true);
    setFailure('');
    try {
      const next = await backend.tabletCompanion(
        action,
        action === 'stop' ? undefined : scope,
        mode,
      );
      if (request === requestSequence.current) setStatus(next);
    } catch (error) {
      if (request === requestSequence.current)
        setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      mutating.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-hd-tablet-dialog>
        <DialogHeader>
          <DialogTitle>{t('Tablet companion')}</DialogTitle>
          <DialogDescription>
            {t(
              'Pair a browser with the saved slide. Paired devices can annotate this slide and save layered artwork to it.',
            )}
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm">
          {t(
            'Local pairing stays on this Windows computer. A tablet on another device needs a configured private link.',
          )}
        </p>
        {!status && !failure && <p aria-live="polite">{t('Checking tablet status…')}</p>}
        {status && !status.running && (
          <div className="space-y-2">
            <p className="text-sm">
              {scope
                ? `${t('Saved slide')}: ${pageLabel ?? scope.pageId}`
                : t('Open and save an editable slide before pairing.')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={!scope || busy} onClick={() => void perform('start', 'local')}>
                {t('Start tablet pairing')}
              </Button>
              {status.privateConfigured === 'ready' && (
                <Button
                  variant="outline"
                  disabled={!scope || busy}
                  onClick={() => void perform('start', 'private')}
                >
                  {t('Start private tablet pairing')}
                </Button>
              )}
            </div>
            {status.privateConfigured === 'invalid' && (
              <p className="text-xs text-warning">
                {t('Private profile invalid. Local pairing is still available.')}
              </p>
            )}
          </div>
        )}
        {status?.running && (
          <div className="space-y-3">
            <p className="text-sm">
              {t('Paired slide')}: {status.pageLabel ?? status.pageId}
              {' · '}
              <span aria-live="polite">
                {t('Paired devices')}: {status.paired}
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              {t('Closing this dialog keeps the session open. Stop it here or close the Project.')}
            </p>
            <div className="text-sm">
              <p>
                {status.mode === 'private' ? t('Private tablet address') : t('Local test address')}
              </p>
              <output className="break-all">{status.origin}</output>
            </div>
            {status.code && status.expiresAt && status.expiresAt > Date.now() && (
              <label className="block space-y-1 text-sm">
                <span>{t('One-time pairing code')}</span>
                <input
                  className="block w-full rounded-md border p-2 font-mono"
                  readOnly
                  value={status.code}
                />
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={busy || scope?.pageId !== status.pageId}
                onClick={() => void perform('invite')}
              >
                {t('New pairing code')}
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => void perform('stop')}>
                {t('Stop tablet session')}
              </Button>
            </div>
          </div>
        )}
        {failure && (
          <p role="alert" className="text-sm text-destructive">
            {failure}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
