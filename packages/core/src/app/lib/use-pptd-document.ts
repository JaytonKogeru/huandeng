import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { desktopHost } from './huandeng-desktop';
import { uiText as t } from './huandeng-locale';
import { PptdBackend } from './pptd-backend';
import { PptdCloseTasks } from './pptd-close-tasks';
import { draftHasChanges, PptdDocumentClient } from './pptd-document';
import { workspaceLayoutForLeave } from './pptd-preferences';

export function usePptdDocument(auxiliaryDirty = false, importingAssets = false) {
  const [backend] = useState(() => new PptdBackend());
  const [client] = useState(() => new PptdDocumentClient(backend));
  const [closeTasks] = useState(() => new PptdCloseTasks());
  const state = useSyncExternalStore(client.subscribe, client.getState);
  const pendingWork = useRef({ auxiliaryDirty, importingAssets });
  const reportCloseState = useRef<() => void>(() => {});
  const generation = useRef(0);
  const renderedGeneration = closeTasks.renderGeneration();
  useLayoutEffect(() => {
    pendingWork.current = { auxiliaryDirty, importingAssets };
    reportCloseState.current();
    closeTasks.acknowledgeRender(renderedGeneration);
  }, [auxiliaryDirty, importingAssets, closeTasks, renderedGeneration]);

  useEffect(() => {
    void client.connect();
    return () => client.disconnect();
  }, [client]);

  useEffect(() => {
    const dirty = () => {
      const current = client.getState();
      return Boolean(
        pendingWork.current.auxiliaryDirty ||
          pendingWork.current.importingAssets ||
          closeTasks.isBusy() ||
          current.loading ||
          !current.snapshot ||
          current.saving ||
          current.canRetry ||
          current.recoveryRequired ||
          Object.values(current.drafts).some(draftHasChanges),
      );
    };
    const desktop = desktopHost();
    const report = () =>
      desktop?.reportCloseState?.({
        generation: ++generation.current,
        dirty: dirty(),
      });
    reportCloseState.current = report;
    const unsubscribeDocument = client.subscribe(report);
    const unsubscribeTasks = closeTasks.subscribe(report);
    const unsubscribeClosing = desktop?.onClosingChanged?.((closing) =>
      closeTasks.setClosing(closing),
    );
    report();
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      reportCloseState.current = () => {};
      unsubscribeDocument();
      unsubscribeTasks();
      unsubscribeClosing?.();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [client, closeTasks]);

  useEffect(
    () =>
      desktopHost()?.onBeforeLeave(async () => {
        const assertPendingWork = () => {
          if (client.getState().loading || !client.getState().snapshot)
            throw new Error(t('The Project is still loading. Wait before closing it.'));
          if (pendingWork.current.importingAssets || closeTasks.isBusy())
            throw new Error(
              t('Work is still in progress. Wait for it to finish before closing this project.'),
            );
          if (pendingWork.current.auxiliaryDirty)
            throw new Error(t('Save or discard the pending drafts before closing this project.'));
        };
        assertPendingWork();
        await client.flushAll().catch((error: unknown) => {
          throw new Error(t(error instanceof Error ? error.message : String(error)));
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
        assertPendingWork();
        const current = client.getState();
        if (current.canRetry) throw new Error(t('还有一次保存尚未确认，请先重试同一次保存。'));
        if (
          current.loading ||
          !current.snapshot ||
          current.saving ||
          current.recoveryRequired ||
          Object.values(current.drafts).some(draftHasChanges)
        )
          throw new Error(t('Save or discard the pending drafts before closing this project.'));
        reportCloseState.current();
        return { workspaceLayout: workspaceLayoutForLeave() };
      }),
    [client, closeTasks],
  );

  return { client, backend, state, closeTasks };
}
