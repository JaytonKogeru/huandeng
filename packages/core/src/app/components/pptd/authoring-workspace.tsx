import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { wheelZoomScale } from '@/lib/pptd-viewport-zoom';
import type { PageAnimation } from '../../../pptd/animation-model';
import type { PageTransition } from '../../../pptd/page-transition';
import { AnimationPanel } from './animation-panel';
import { PptdEditorCanvas } from './editor-canvas';
import { type EmptySlideActions, EmptySlideStart } from './empty-slide-start';

export interface AuthoringWorkspaceControls {
  getState(): {
    left: number;
    top: number;
    width: number;
    height: number;
    scrollWidth: number;
    scrollHeight: number;
  } | null;
  scrollTo(left: number, top: number): void;
}

interface AuthoringWorkspaceProps {
  controlsRef?: RefObject<AuthoringWorkspaceControls | null>;
  canvas: ComponentProps<typeof PptdEditorCanvas>;
  footer?: ReactNode;
  paint?: ReactNode;
  onZoom?: (scale: number) => void;
  timelineOpen: boolean;
  timelineTarget?: HTMLElement | null;
  timelineDisabled: boolean;
  previewResetKey: number;
  onTimelineChange: (
    timeline: PageAnimation | null,
    expectedPageRevision: string,
  ) => Promise<unknown>;
  onTimelineDirty: (dirty: boolean) => void;
  onPreviewModeChange: (active: boolean) => void;
  onTransitionChange?: (
    transition: PageTransition | null,
    expectedPageRevision: string,
  ) => Promise<unknown>;
  onSelectTargets?: (elementIds: string[]) => void;
  emptySlideActions?: EmptySlideActions;
}

export function AuthoringWorkspace({
  controlsRef,
  canvas,
  footer,
  paint,
  onZoom,
  timelineOpen,
  timelineTarget,
  timelineDisabled,
  previewResetKey,
  onTimelineChange,
  onTimelineDirty,
  onPreviewModeChange,
  onTransitionChange,
  onSelectTargets,
  emptySlideActions,
}: AuthoringWorkspaceProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  useImperativeHandle(
    controlsRef,
    () => ({
      getState: () => {
        const viewport = viewportRef.current;
        return viewport
          ? {
              left: viewport.scrollLeft,
              top: viewport.scrollTop,
              width: viewport.clientWidth,
              height: viewport.clientHeight,
              scrollWidth: viewport.scrollWidth,
              scrollHeight: viewport.scrollHeight,
            }
          : null;
      },
      scrollTo: (left, top) => {
        const viewport = viewportRef.current;
        if (!viewport || paint) throw new Error('The canvas viewport is unavailable.');
        viewport.scrollTo({ left, top, behavior: 'instant' });
      },
    }),
    [paint],
  );
  const measuredScale = useRef(canvas.scale ?? 1);
  const zoomAnchor = useRef<{ x: number; y: number; clientX: number; clientY: number } | null>(
    null,
  );
  const onZoomRef = useRef(onZoom);
  onZoomRef.current = onZoom;
  const reportScale = useCallback(
    (value: number) => {
      measuredScale.current = value;
      canvas.onScaleChange?.(value);
    },
    [canvas.onScaleChange],
  );
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const wheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !onZoomRef.current || event.altKey) return;
      const slide = viewport.querySelector<HTMLElement>('[data-osd-canvas]');
      if (!slide) return;
      event.preventDefault();
      event.stopPropagation();
      const rect = slide.getBoundingClientRect();
      const current = measuredScale.current;
      const next = wheelZoomScale(current, event.deltaY, event.deltaMode, viewport.clientHeight);
      if (next === current) return;
      const renderedScale = rect.width / slide.offsetWidth;
      zoomAnchor.current = {
        x: (event.clientX - rect.left) / renderedScale,
        y: (event.clientY - rect.top) / renderedScale,
        clientX: event.clientX,
        clientY: event.clientY,
      };
      measuredScale.current = next;
      onZoomRef.current(next);
    };
    viewport.addEventListener('wheel', wheel, { passive: false });
    return () => viewport.removeEventListener('wheel', wheel);
  }, []);
  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    const viewport = viewportRef.current;
    zoomAnchor.current = null;
    if (!anchor || !viewport || canvas.scale === undefined) return;
    const slide = viewport.querySelector<HTMLElement>('[data-osd-canvas]');
    if (!slide) return;
    const rect = slide.getBoundingClientRect();
    viewport.scrollLeft += rect.left + anchor.x * canvas.scale - anchor.clientX;
    viewport.scrollTop += rect.top + anchor.y * canvas.scale - anchor.clientY;
  }, [canvas.scale]);
  const [preview, setPreview] = useState<{ timeMs: number; timeline: PageAnimation } | null>(null);
  const showPreview = useCallback((timeMs: number | null, timeline: PageAnimation | null) => {
    setPreview(timeMs === null || !timeline ? null : { timeMs, timeline });
  }, []);
  const active = timelineOpen && preview !== null;
  useEffect(() => {
    onPreviewModeChange(active);
  }, [active, onPreviewModeChange]);
  useEffect(() => () => onPreviewModeChange(false), [onPreviewModeChange]);
  const identity = `${canvas.page.pageId}:${canvas.page.occurrenceId ?? ''}:${canvas.page.versionId ?? ''}`;
  useEffect(() => {
    void identity;
    setPreview(null);
  }, [identity]);
  const previewTimeline = active ? preview?.timeline : null;
  const renderedPage = useMemo(
    () =>
      previewTimeline
        ? { ...canvas.page, data: { ...canvas.page.data, timeline: previewTimeline } }
        : canvas.page,
    [canvas.page, previewTimeline],
  );
  const timeline =
    !paint && timelineOpen ? (
      <AnimationPanel
        page={canvas.page}
        selectedIds={canvas.selectedIds}
        disabled={timelineDisabled}
        previewResetKey={previewResetKey}
        onChange={onTimelineChange}
        onPreview={showPreview}
        onDirtyChange={onTimelineDirty}
        onTransitionChange={onTransitionChange}
        onSelectTargets={onSelectTargets}
      />
    ) : null;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-hd-authoring-workspace>
      <EmptySlideStart
        page={canvas.page}
        disabled={canvas.disabled || timelineOpen || !!canvas.insertionTool || !!paint}
        actions={emptySlideActions}
      />
      {paint}
      <div
        hidden={!!paint}
        ref={viewportRef}
        className="relative min-h-0 flex-1 overflow-auto p-6 md:p-8"
        data-hd-canvas-viewport
      >
        <div
          className="relative h-full w-full"
          style={
            canvas.scale === undefined
              ? undefined
              : {
                  minWidth: `max(100%, ${canvas.size[0] * canvas.scale}px)`,
                  minHeight: `max(100%, ${canvas.size[1] * canvas.scale}px)`,
                }
          }
        >
          <PptdEditorCanvas
            {...canvas}
            onScaleChange={reportScale}
            key={identity}
            page={renderedPage}
            previewTimeMs={active ? preview?.timeMs : null}
            disabled={canvas.disabled || active}
            selectedIds={active ? [] : canvas.selectedIds}
            insertionTool={active ? null : canvas.insertionTool}
            autoEditId={active ? null : canvas.autoEditId}
          />
        </div>
      </div>
      {!paint && footer}
      {timelineTarget === undefined
        ? timeline
        : timelineTarget && timeline
          ? createPortal(timeline, timelineTarget)
          : null}
    </div>
  );
}
