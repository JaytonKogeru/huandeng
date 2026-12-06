import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { uiText as t, useHuandengLocale } from '@/lib/huandeng-locale';
import { revisionedAssetUrl } from '@/lib/pptd-asset-revision';
import { pptdAssetUrl } from '@/lib/pptd-backend';
import { usePptdResourceRefresh } from '@/lib/use-pptd-resource-refresh';
import { executeVideoRuntime, VideoControlContext } from '@/lib/video-control';
import type { PageSnapshot, PptdElement } from '../../../pptd/types';
import { videoPlayback, videoPoster } from '../../../pptd/video-element';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';

export function VideoPlayer({
  element,
  assetUrl,
  active = true,
  pageId,
  scope = 'presentation',
}: {
  element: PptdElement;
  assetUrl: (source: string) => string;
  active?: boolean;
  pageId?: string;
  scope?: 'preview' | 'presentation';
}) {
  useHuandengLocale();
  const refresh = usePptdResourceRefresh();
  const video = useRef<HTMLVideoElement>(null);
  const source = typeof element.src === 'string' ? assetUrl(element.src) : '';
  const poster = videoPoster(element);
  const posterUrl = typeof poster.src === 'string' ? assetUrl(poster.src) : undefined;
  const playback = videoPlayback(element);
  const key = `${source}:${refresh}`;
  const control = useContext(VideoControlContext);
  useLayoutEffect(() => {
    if (!control || !pageId || !active) return;
    return control.registerPlayer(
      { pageId, elementId: element.elementId, scope },
      async (command) => {
        if (!video.current) throw new Error('The media element is unavailable.');
        return executeVideoRuntime(video.current, active, command);
      },
    );
  }, [control, pageId, element.elementId, scope, active]);
  const [failed, setFailed] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!active) video.current?.pause();
  }, [active]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: A new key replaces the native video node, so its lifecycle listener must be rebound.
  useEffect(() => {
    const current = video.current;
    const pauseHidden = () => {
      if (document.hidden) current?.pause();
    };
    document.addEventListener('visibilitychange', pauseHidden);
    return () => {
      current?.pause();
      document.removeEventListener('visibilitychange', pauseHidden);
    };
  }, [key]);
  const fit =
    (element.fit as { mode?: 'contain' | 'cover' | 'fill' } | undefined)?.mode ?? 'contain';
  return (
    <div className="relative h-full w-full" data-hd-video-player data-osd-interactive>
      <video
        key={key}
        ref={video}
        src={source}
        poster={posterUrl}
        controls
        muted={playback.muted}
        loop={playback.loop}
        playsInline
        preload="metadata"
        aria-label={typeof element.sourceName === 'string' ? element.sourceName : t('视频预览')}
        style={{
          width: '100%',
          height: '100%',
          objectFit: fit,
          background: '#000',
          cursor: 'auto',
        }}
        onError={() => setFailed(key)}
        onPlay={(event) => {
          if (!active) event.currentTarget.pause();
        }}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') event.stopPropagation();
        }}
      />
      {failed === key && (
        <p role="alert" className="absolute inset-x-0 top-0 bg-black/80 p-2 text-sm text-white">
          {t('视频无法播放。请检查素材或刷新视图。')}
        </p>
      )}
    </div>
  );
}

export function VideoPreview({ element, page }: { element: PptdElement; page: PageSnapshot }) {
  const [open, setOpen] = useState(false);
  const control = useContext(VideoControlContext);
  useLayoutEffect(
    () =>
      control?.registerPreview(
        { pageId: page.pageId, elementId: element.elementId, scope: 'preview' },
        setOpen,
      ),
    [control, page.pageId, element.elementId],
  );
  useHuandengLocale();
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} data-hd-preview-video>
        {t('预览视频')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{t('视频预览')}</DialogTitle>
            <DialogDescription>
              {t('使用播放器控制播放与声音。默认静音，静态导出使用视频封面。')}
            </DialogDescription>
          </DialogHeader>
          <div className="aspect-video min-h-0 overflow-hidden bg-black">
            {open && (
              <VideoPlayer
                pageId={page.pageId}
                scope="preview"
                element={element}
                assetUrl={(source) => revisionedAssetUrl(source, pptdAssetUrl(source), page)}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
