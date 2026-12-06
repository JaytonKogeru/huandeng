import { useEffect, useState } from 'react';
import { useHuandengLocale } from '@/lib/huandeng-locale';
import type { readLocalFigure } from '@/lib/pptd-local-figure';
import type { PageSnapshot } from '../../../pptd/types';
import { SlideCanvas } from '../slide-canvas';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { PptdPageRenderer } from './renderer';

export type LocalFigureCandidate = ReturnType<typeof readLocalFigure> & {
  source?: File;
  pageId: string;
  recognizing?: boolean;
};

export function LocalFigureDialog({
  candidate,
  page,
  close,
  insert,
  useOriginal,
  stop,
}: {
  candidate: LocalFigureCandidate;
  page: PageSnapshot;
  close: () => void;
  insert: () => void;
  useOriginal: () => void;
  stop?: () => void;
}) {
  const { locale } = useHuandengLocale();
  const zh = locale.startsWith('zh');
  const [sourceUrl, setSourceUrl] = useState('');
  useEffect(() => {
    if (!candidate.source) return;
    const url = URL.createObjectURL(candidate.source);
    setSourceUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [candidate.source]);
  const [left, top, width, height] = candidate.previewBounds;
  const elements = candidate.elements.map((element) => {
    const [x, y, w, h] = element.bounds ?? [0, 0, 1, 1];
    const bounds: [number, number, number, number] = [x - left, y - top, w, h];
    return { ...element, bounds };
  });
  const preview = { ...page, data: { ...page.data, elements, background: undefined } };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="w-[calc(100vw-3rem)] !max-w-5xl" data-hd-local-figure-review>
        <DialogHeader>
          <DialogTitle>{zh ? '检查可编辑图形' : 'Review editable figure'}</DialogTitle>
          <DialogDescription>
            {zh
              ? '对照原图检查文字、箭头和曲线。插入后即可在画布上分别编辑每个对象或继续绘图。'
              : 'Compare labels, arrows and curves with the original. Each inserted object can be edited on the canvas alongside your drawing.'}
          </DialogDescription>
        </DialogHeader>
        <div className={candidate.source ? 'grid grid-cols-2 gap-4' : ''}>
          {candidate.source && (
            <section>
              <h3 className="mb-2 text-sm font-medium">{zh ? '原图' : 'Original'}</h3>
              <div className="flex h-56 items-center justify-center rounded-lg border bg-white">
                {sourceUrl && (
                  <img
                    alt={zh ? '原图' : 'Original'}
                    className="max-h-full max-w-full object-contain"
                    src={sourceUrl}
                  />
                )}
              </div>
            </section>
          )}
          <section>
            <h3 className="mb-2 text-sm font-medium">{zh ? '可编辑图形' : 'Editable objects'}</h3>
            <div className="relative h-56 overflow-hidden rounded-lg border bg-white">
              <SlideCanvas width={width} height={height} flat freezeMotion>
                <PptdPageRenderer page={preview} size={[width, height]} />
              </SlideCanvas>
            </div>
          </section>
        </div>
        <p className="text-sm">
          {zh
            ? candidate.textCount +
              ' 个文本对象，' +
              (candidate.elements.length - candidate.textCount) +
              ' 个图形对象'
            : candidate.textCount +
              ' text objects, ' +
              (candidate.elements.length - candidate.textCount) +
              ' shapes'}
        </p>
        {candidate.recognizing && (
          <p role="status">{zh ? '正在识别图形…' : 'Recognizing figure…'}</p>
        )}
        {candidate.needsReview && candidate.warnings.length > 0 && (
          <div role="status" className="rounded-lg border border-amber-600/40 p-3 text-sm">
            <strong>{zh ? '识别结果需要核对' : 'Recognition needs review'}</strong>
            <ul className="list-inside list-disc">
              {[...new Set(candidate.warnings)].map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={close}>
            {zh ? '取消' : 'Cancel'}
          </Button>
          {candidate.recognizing && (
            <Button variant="outline" onClick={stop}>
              {zh ? '停止识别' : 'Stop recognition'}
            </Button>
          )}
          {candidate.source && (
            <Button
              disabled={candidate.recognizing}
              variant={candidate.needsReview ? 'default' : 'outline'}
              onClick={useOriginal}
            >
              {zh ? '插入原图' : 'Insert original'}
            </Button>
          )}
          <Button
            data-hd-confirm-local-figure
            disabled={!candidate.elements.length}
            variant={candidate.needsReview ? 'outline' : 'default'}
            onClick={insert}
          >
            {candidate.needsReview
              ? zh
                ? '仍插入待修正对象'
                : 'Insert objects to edit anyway'
              : zh
                ? '插入可编辑对象'
                : 'Insert editable objects'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
