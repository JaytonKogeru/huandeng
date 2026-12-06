import { memo, type RefObject, useEffect, useState } from 'react';
import { pptdAssetPreviewUrl } from '@/lib/pptd-backend';
import { cutOccurrenceId } from '../../../pptd/cut-sheet';
import type { PageSize, PageSnapshot } from '../../../pptd/types';
import { SlideCanvas } from '../slide-canvas';
import { PptdPageRenderer, type PptdTheme } from './renderer';

export function useCutAxisVisibility(
  viewport: RefObject<HTMLDivElement | null>,
  pages: PageSnapshot[],
): ReadonlySet<string> {
  const [visible, setVisible] = useState<ReadonlySet<string>>(() => new Set());
  const occurrenceOrder = JSON.stringify(pages.map(cutOccurrenceId));

  useEffect(() => {
    const root = viewport.current;
    const targets = root?.querySelectorAll<HTMLElement>('[data-hd-cut-occurrence]');
    if (!root || !targets?.length || typeof IntersectionObserver === 'undefined') {
      setVisible((previous) => (previous.size ? new Set() : previous));
      return;
    }

    const occurrences = new Set<string>(JSON.parse(occurrenceOrder));
    let active = true;
    const nearby = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        if (!active) return;
        for (const entry of entries) {
          const occurrence = entry.target.getAttribute('data-hd-cut-occurrence');
          if (occurrence === null || !occurrences.has(occurrence)) continue;
          if (entry.isIntersecting) nearby.add(occurrence);
          else nearby.delete(occurrence);
        }
        const next = new Set(nearby);
        setVisible((previous) =>
          previous.size === next.size && [...next].every((id) => previous.has(id))
            ? previous
            : next,
        );
      },
      { root, rootMargin: '0px 240px' },
    );
    for (const target of targets) observer.observe(target);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [viewport, occurrenceOrder]);

  return visible;
}

export const CutAxisThumbnail = memo(function CutAxisThumbnail({
  page,
  size,
  theme,
}: {
  page: PageSnapshot;
  size: PageSize;
  theme: PptdTheme;
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none h-full w-full overflow-hidden"
      data-hd-cut-thumbnail={cutOccurrenceId(page)}
      inert
    >
      <SlideCanvas width={size[0]} height={size[1]} flat freezeMotion>
        <PptdPageRenderer page={page} size={size} theme={theme} assetUrl={pptdAssetPreviewUrl} />
      </SlideCanvas>
    </div>
  );
});
