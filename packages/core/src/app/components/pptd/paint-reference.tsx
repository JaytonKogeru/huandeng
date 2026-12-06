import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { annotationPaths } from '../../../pptd/annotation-paths';
import type { PageSize, PageSnapshot, SlideReviewAnnotation } from '../../../pptd/types';
import { paintCanvasSize } from './paint-frame';
import { PptdPageRenderer, type PptdTheme } from './renderer';

export async function capturePaintReference(
  page: PageSnapshot,
  size: PageSize,
  theme: PptdTheme,
  paintElementId?: string,
  marks: readonly SlideReviewAnnotation[] = [],
  selectedId?: string,
): Promise<ArrayBuffer> {
  const data = {
    ...page.data,
    elements: page.data.elements.filter(({ elementId }) => elementId !== paintElementId),
  };
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, {
    position: 'fixed',
    left: '-99999px',
    top: '0',
    pointerEvents: 'none',
  });
  document.body.append(host);
  const root = createRoot(host);
  try {
    flushSync(() =>
      root.render(
        <PptdPageRenderer page={{ ...page, data }} size={size} theme={theme} mediaMode="poster" />,
      ),
    );
    const slide = host.firstElementChild as HTMLElement;
    const [canvasWidth, canvasHeight] = paintCanvasSize(size);
    await Promise.race([
      Promise.all([
        document.fonts.ready,
        ...Array.from(slide.querySelectorAll('img'), (img) => img.decode()),
      ]),
      new Promise((resolve) => window.setTimeout(resolve, 4500)),
    ]);
    const { toBlob } = await import('html-to-image');
    const reference = await toBlob(slide, {
      width: size[0],
      height: size[1],
      canvasWidth,
      canvasHeight,
      pixelRatio: 1,
      skipAutoScale: true,
    });
    if (!reference?.size) throw new Error('The current slide reference did not render.');
    if (!marks.length) return reference.arrayBuffer();
    const canvas = document.createElement('canvas');
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('The drawing guide did not render.');
    const bitmap = await createImageBitmap(reference);
    try {
      ctx.drawImage(bitmap, 0, 0);
    } finally {
      bitmap.close();
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const mark of marks) {
      ctx.lineWidth = Math.max(
        2,
        Math.min(canvasWidth, canvasHeight) * (mark.id === selectedId ? 0.007 : 0.004),
      );
      ctx.strokeStyle = '#d4104b';
      ctx.beginPath();
      for (const path of annotationPaths(mark)) {
        path.forEach(([x, y], index) => {
          if (index === 0) ctx.moveTo(x * canvasWidth, y * canvasHeight);
          else ctx.lineTo(x * canvasWidth, y * canvasHeight);
        });
      }
      ctx.stroke();
    }
    const guidedReference = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    if (!guidedReference) throw new Error('The drawing guide did not render.');
    return guidedReference.arrayBuffer();
  } finally {
    root.unmount();
    host.remove();
  }
}
