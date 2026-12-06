import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { MAX_ANNOTATION_POINTS_PER_PATH } from '../../../pptd/annotation-paths';

export type MarkupPoint = readonly [number, number];

export interface MarkupOverlayMark {
  id: string;
  points: readonly MarkupPoint[];
  strokes?: readonly (readonly MarkupPoint[])[];
  resolved?: boolean;
}

interface MarkupOverlayProps {
  marks: readonly MarkupOverlayMark[];
  armed: boolean;
  selectedId?: string;
  draft?: readonly (readonly MarkupPoint[])[];
  label?: string;
  onDraw: (points: MarkupPoint[]) => void;
}

const clip = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000;

export function markupPoint(
  rect: Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>,
  x: number,
  y: number,
): MarkupPoint | null {
  if (rect.width <= 0 || rect.height <= 0 || !Number.isFinite(x) || !Number.isFinite(y))
    return null;
  return [clip((x - rect.left) / rect.width), clip((y - rect.top) / rect.height)];
}

export function markupPath(points: readonly MarkupPoint[]) {
  return points.map(([x, y], i) => `${(i ? 'L' : 'M') + x} ${y}`).join('');
}

/** Editor chrome only. Mount beside guides, not inside the slide renderer. */
export function MarkupOverlay({
  marks,
  armed,
  selectedId,
  draft,
  label = 'Draw an editorial markup region',
  onDraw,
}: MarkupOverlayProps) {
  const active = useRef<{ id: number; points: MarkupPoint[] } | null>(null);
  const [live, setLive] = useState<MarkupPoint[]>([]);

  useEffect(() => {
    if (!armed) active.current = null;
  }, [armed]);

  function start(event: PointerEvent<SVGSVGElement>) {
    if (!armed || event.button !== 0 || !event.isPrimary) return;
    const point = markupPoint(
      event.currentTarget.getBoundingClientRect(),
      event.clientX,
      event.clientY,
    );
    if (!point) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    active.current = { id: event.pointerId, points: [point] };
    setLive([point]);
  }

  function track(event: PointerEvent<SVGSVGElement>, final = false) {
    const stroke = active.current;
    if (!armed || !stroke || stroke.id !== event.pointerId) return;
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const native = event.nativeEvent;
    const samples = final ? [native] : (native.getCoalescedEvents?.() ?? []);
    for (const sample of samples.length ? samples : [native]) {
      const point = markupPoint(rect, sample.clientX, sample.clientY);
      if (!point) continue;
      const last = stroke.points[stroke.points.length - 1];
      const distance = Math.hypot(point[0] - last[0], point[1] - last[1]);
      if (distance < (final ? 0.0001 : 0.0015)) continue;
      if (stroke.points.length >= MAX_ANNOTATION_POINTS_PER_PATH) {
        stroke.points = stroke.points.filter((_, i) => i % 2 === 0);
      }
      stroke.points.push(point);
    }
    if (final) {
      active.current = null;
      setLive([]);
      if (
        stroke.points.length >= 3 &&
        stroke.points.some(
          ([x, y]) => Math.hypot(x - stroke.points[0][0], y - stroke.points[0][1]) >= 0.008,
        )
      )
        onDraw(stroke.points);
    } else {
      setLive(stroke.points.slice());
    }
  }

  function cancel(event: PointerEvent<SVGSVGElement>) {
    if (active.current?.id !== event.pointerId) return;
    event.stopPropagation();
    active.current = null;
    setLive([]);
  }

  const draftPath = [...(draft ?? []), ...(armed && active.current ? [live] : [])]
    .map(markupPath)
    .join('');
  return (
    <div className="pointer-events-none absolute inset-0 z-20" data-hd-markup-overlay>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: suppress pointer click-through; no click action. */}
      <svg
        className="absolute inset-0 block h-full w-full overflow-visible"
        style={{
          pointerEvents: armed ? 'auto' : 'none',
          cursor: armed ? 'crosshair' : undefined,
          touchAction: armed ? 'none' : undefined,
        }}
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        role="img"
        aria-label={label}
        onPointerDown={start}
        onPointerMove={(event) => track(event)}
        onPointerUp={(event) => track(event, true)}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onClick={(event) => {
          if (armed) event.stopPropagation();
        }}
      >
        {marks.map((mark) => (
          <path
            key={mark.id}
            data-markup-id={mark.id}
            data-selected={selectedId === mark.id}
            data-resolved={!!mark.resolved}
            d={[mark.points, ...(mark.strokes ?? [])].map(markupPath).join('')}
            fill="none"
            stroke={mark.resolved ? '#64748b' : '#e11d48'}
            opacity={mark.resolved ? 0.68 : 1}
            strokeWidth={selectedId === mark.id ? 4 : 3}
            vectorEffect="non-scaling-stroke"
            strokeDasharray={mark.resolved ? '4 4' : undefined}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {draftPath && (
          <path
            data-markup-draft="true"
            d={draftPath}
            fill="none"
            stroke="#fb7185"
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>
      {marks.map(
        (mark, index) =>
          mark.points.length > 0 && (
            <span
              key={mark.id}
              aria-hidden="true"
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full px-1.5 py-0.5 text-[11px] leading-none font-semibold text-white shadow"
              style={{
                left: `${mark.points[0][0] * 100}%`,
                top: `${mark.points[0][1] * 100}%`,
                backgroundColor: mark.resolved ? '#64748b' : '#be123c',
              }}
            >
              {index + 1}
            </span>
          ),
      )}
    </div>
  );
}
