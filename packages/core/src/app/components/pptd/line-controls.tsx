import { useEffect, useRef, useState } from 'react';
import { capturePointerGesture } from '@/lib/pointer-gesture';
import { editableCurvePoints, lineControlPatch, lineSvgPath } from '@/lib/pptd-line-curve';
import type { PptdElement } from '../../../pptd/types';

type Props = {
  element: PptdElement;
  scale: number;
  onCommit: (elementId: string, fields: Record<string, unknown>) => void;
};

export function LineControls({ element, scale, onCommit }: Props) {
  const cancel = useRef<null | (() => void)>(null);
  const [preview, setPreview] = useState<ReturnType<typeof lineControlPatch>>();
  useEffect(() => () => cancel.current?.(), []);
  const active = preview ? { ...element, ...preview } : element;
  const points = editableCurvePoints(active);
  if (!points.length) return null;
  const [x, y] = active.bounds ?? [0, 0];
  return (
    <div
      data-hd-selection={element.elementId}
      className="pointer-events-none absolute inset-0 z-[3]"
    >
      {preview && (
        <svg aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible">
          <path
            d={lineSvgPath(active)}
            transform={`translate(${x},${y})`}
            fill="none"
            stroke="var(--brand)"
            strokeWidth={2 / scale}
          />
        </svg>
      )}
      {points.slice(1, -1).map((point, i) => (
        <button
          // biome-ignore lint/suspicious/noArrayIndexKey: A control point's slot stays fixed during a drag, unlike its coordinates.
          key={i}
          type="button"
          aria-label={`Curve control ${i + 1}`}
          data-hd-line-control={i + 1}
          title="Drag to bend line"
          className="pointer-events-auto absolute touch-none cursor-crosshair rounded-full border-2 border-[var(--brand)] bg-white"
          style={{
            left: point.x,
            top: point.y,
            width: 16 / scale,
            height: 16 / scale,
            transform: 'translate(-50%, -50%)',
          }}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0 || cancel.current) return;
            event.preventDefault();
            event.stopPropagation();
            const { clientX, clientY } = event;
            let next: ReturnType<typeof lineControlPatch>;
            cancel.current = capturePointerGesture({
              target: event.currentTarget,
              pointerId: event.pointerId,
              onMove: (move) => {
                const dx = move.clientX - clientX;
                const dy = move.clientY - clientY;
                next =
                  Math.hypot(dx, dy) < 2
                    ? undefined
                    : lineControlPatch(element, i + 1, {
                        x: point.x + dx / scale,
                        y: point.y + dy / scale,
                      });
                setPreview(next);
              },
              onFinish: (cancelled) => {
                cancel.current = null;
                setPreview(undefined);
                if (!cancelled && next) onCommit(element.elementId, next);
              },
            });
          }}
        />
      ))}
    </div>
  );
}
