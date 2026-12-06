import { createContext } from 'react';
import type { VideoCommand } from '../../pptd/desktop-command-contract';

export type VideoTarget = Pick<VideoCommand, 'pageId' | 'elementId'> & {
  scope: 'preview' | 'presentation';
};
export type VideoRuntimeCommand = Exclude<VideoCommand, { action: 'open' | 'close' }>;
export type VideoController = (command: VideoCommand) => Promise<unknown>;

const key = (target: VideoTarget) =>
  JSON.stringify([target.pageId, target.elementId, target.scope]);

/** Per-Editor registrations from actual video components, never arbitrary DOM selectors. */
export function createVideoControlRegistry() {
  const players = new Map<string, Set<VideoController>>();
  const previews = new Map<string, Set<(open: boolean) => void>>();
  const register = <T>(map: Map<string, Set<T>>, target: VideoTarget, controller: T) => {
    const id = key(target);
    const entries = map.get(id) ?? new Set<T>();
    entries.add(controller);
    map.set(id, entries);
    return () => {
      entries.delete(controller);
      if (entries.size === 0) map.delete(id);
    };
  };
  return {
    registerPlayer: (target: VideoTarget, controller: VideoController) =>
      register(players, target, controller),
    registerPreview: (target: VideoTarget, controller: (open: boolean) => void) =>
      register(previews, target, controller),
    async execute(command: VideoCommand) {
      const target = {
        pageId: command.pageId,
        elementId: command.elementId,
        scope: command.scope ?? 'preview',
      } as const;
      const id = key(target);
      if (command.action === 'open' || command.action === 'close') {
        if (target.scope !== 'preview')
          throw new Error('Only an Inspector video preview has an open or close action.');
        const entries = previews.get(id);
        if (entries?.size !== 1)
          throw new Error('Select this video in Inspector Properties before opening its preview.');
        [...entries][0](command.action === 'open');
        return { ...target, open: command.action === 'open' };
      }
      const entries = players.get(id);
      if (!entries?.size && command.action === 'state')
        return { ...target, mounted: false, open: false };
      if (entries?.size !== 1)
        throw new Error('The exact video player is not active or is ambiguous.');
      return { ...target, mounted: true, ...((await [...entries][0](command)) as object) };
    },
  };
}
export const VideoControlContext = createContext<ReturnType<
  typeof createVideoControlRegistry
> | null>(null);

export function videoRuntimeState(video: HTMLVideoElement, active: boolean) {
  return {
    active,
    open: true,
    readyState: video.readyState,
    playing: !video.paused && !video.ended,
    timeMs: Math.round(video.currentTime * 1000),
    durationMs: Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : null,
    muted: video.muted,
    volume: video.volume,
    loop: video.loop,
    rate: video.playbackRate,
    fullscreen: video.ownerDocument.fullscreenElement === video,
    error: video.error ? { code: video.error.code, message: video.error.message } : null,
  };
}
function mediaReady(
  video: HTMLVideoElement,
  predicate: () => boolean,
  events: string[],
  change?: () => void,
) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      for (const event of events) video.removeEventListener(event, check);
      video.removeEventListener('error', failed);
      if (error) reject(error);
      else resolve();
    };
    const check = () => {
      if (predicate()) finish();
    };
    const failed = () =>
      finish(new Error(video.error?.message || 'The video could not be loaded.'));
    const timer = setTimeout(
      () => finish(new Error('The video did not acknowledge the requested media state.')),
      10000,
    );
    for (const event of events) video.addEventListener(event, check);
    video.addEventListener('error', failed);
    try {
      change?.();
    } catch (error) {
      finish(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    if (video.error) failed();
    else check();
  });
}

/** Human native media controls and Agent commands operate on this same media element. */
export async function executeVideoRuntime(
  video: HTMLVideoElement,
  active: boolean,
  command: VideoCommand,
) {
  if (command.action === 'play') {
    if (!active || video.ownerDocument.hidden) throw new Error('This video is hidden or inactive.');
    await video.play(); // Preserve browser autoplay and OS permission failures.
  } else if (command.action === 'pause') video.pause();
  else if (command.action === 'seek') {
    await mediaReady(video, () => video.readyState > 0, ['loadedmetadata']);
    const timeMs = command.timeMs;
    if (!Number.isFinite(video.duration) || timeMs > video.duration * 1000)
      throw new Error('Seek exceeds the loaded video duration.');
    await mediaReady(
      video,
      () => !video.seeking && Math.abs(video.currentTime * 1000 - timeMs) < 2,
      ['seeked', 'timeupdate'],
      () => {
        video.currentTime = timeMs / 1000;
      },
    );
  } else if (command.action === 'settings') {
    if (command.muted !== undefined) video.muted = command.muted;
    if (command.volume !== undefined) video.volume = command.volume;
    if (command.rate !== undefined) video.playbackRate = command.rate;
    if (command.loop !== undefined) video.loop = command.loop;
  } else if (command.action === 'fullscreen') {
    if (command.enabled && video.ownerDocument.fullscreenElement !== video)
      await video.requestFullscreen();
    else if (!command.enabled && video.ownerDocument.fullscreenElement === video)
      await video.ownerDocument.exitFullscreen();
  } else if (command.action !== 'state') throw new Error('Unsupported media runtime action.');
  return videoRuntimeState(video, active);
}
