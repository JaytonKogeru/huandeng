import { describe, expect, it, vi } from 'vitest';
import { createVideoControlRegistry, executeVideoRuntime } from './video-control';

const target = { pageId: 'page-a', elementId: 'video-a', scope: 'preview' as const };
const base = { type: 'video' as const, ...target };

function nativeMedia() {
  const media = Object.assign(new EventTarget(), {
    currentTime: 0,
    duration: 10,
    paused: true,
    ended: false,
    seeking: false,
    readyState: 1,
    volume: 1,
    muted: true,
    loop: false,
    playbackRate: 1,
    error: null,
    ownerDocument: {
      hidden: false,
      fullscreenElement: null as unknown,
      exitFullscreen: vi.fn(async () => {
        media.ownerDocument.fullscreenElement = null;
      }),
    },
    play: vi.fn(async () => {
      media.paused = false;
    }),
    pause: vi.fn(() => {
      media.paused = true;
    }),
    requestFullscreen: vi.fn(async () => {
      media.ownerDocument.fullscreenElement = media;
    }),
  });
  return { media, video: media as unknown as HTMLVideoElement };
}

describe('typed live media control', () => {
  it('scopes real preview callbacks and cleans up registrations on unmount', async () => {
    const control = createVideoControlRegistry();
    const open = vi.fn();
    const detach = control.registerPreview(target, open);
    await control.execute({ ...base, action: 'open' });
    expect(open).toHaveBeenCalledWith(true);
    await control.execute({ ...base, action: 'close' });
    expect(open).toHaveBeenLastCalledWith(false);
    await expect(
      control.execute({ ...base, pageId: 'other-page', action: 'open' }),
    ).rejects.toThrow('Select this video');
    detach();
    await expect(control.execute({ ...base, action: 'open' })).rejects.toThrow();
  });

  it('does not select an arbitrary player when duplicate targets are mounted', async () => {
    const control = createVideoControlRegistry();
    const first = vi.fn(async () => ({ playing: false }));
    const second = vi.fn(async () => ({ playing: true }));
    control.registerPlayer(target, first);
    const detach = control.registerPlayer(target, second);
    await expect(control.execute({ ...base, action: 'play' })).rejects.toThrow('ambiguous');
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
    detach();
    expect(await control.execute({ ...base, action: 'state' })).toMatchObject({
      mounted: true,
      playing: false,
    });
  });

  it('reports closed preview state and preserves native autoplay rejection', async () => {
    const control = createVideoControlRegistry();
    expect(await control.execute({ ...base, action: 'state' })).toMatchObject({ mounted: false });
    const { media, video } = nativeMedia();
    media.play.mockRejectedValueOnce(new Error('NotAllowedError'));
    await expect(executeVideoRuntime(video, true, { ...base, action: 'play' })).rejects.toThrow(
      'NotAllowedError',
    );
    expect(media.paused).toBe(true);
    await expect(executeVideoRuntime(video, false, { ...base, action: 'play' })).rejects.toThrow(
      'inactive',
    );
    expect(media.play).toHaveBeenCalledTimes(1);
  });

  it('waits for the actual seek acknowledgement and rejects seeks beyond duration', async () => {
    const { media, video } = nativeMedia();
    media.seeking = true;
    let acknowledged = false;
    const operation = executeVideoRuntime(video, true, {
      ...base,
      action: 'seek',
      timeMs: 3000,
    }).then((result) => {
      acknowledged = true;
      return result;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(media.currentTime).toBe(3);
    expect(acknowledged).toBe(false);
    media.seeking = false;
    media.dispatchEvent(new Event('seeked'));
    expect(await operation).toMatchObject({ timeMs: 3000, durationMs: 10000 });
    await expect(
      executeVideoRuntime(video, true, { ...base, action: 'seek', timeMs: 11000 }),
    ).rejects.toThrow('duration');
    expect(media.currentTime).toBe(3);
  });

  it('changes the real runtime state without changing persisted document defaults', async () => {
    const { media, video } = nativeMedia();
    expect(
      await executeVideoRuntime(video, true, {
        ...base,
        action: 'settings',
        volume: 0.25,
        muted: false,
        rate: 1.5,
        loop: true,
      }),
    ).toMatchObject({ volume: 0.25, muted: false, rate: 1.5, loop: true });
    await executeVideoRuntime(video, true, { ...base, action: 'play' });
    expect(media.paused).toBe(false);
    expect(await executeVideoRuntime(video, true, { ...base, action: 'pause' })).toMatchObject({
      playing: false,
    });
    expect(
      await executeVideoRuntime(video, true, { ...base, action: 'fullscreen', enabled: true }),
    ).toMatchObject({ fullscreen: true });
    expect(
      await executeVideoRuntime(video, true, { ...base, action: 'fullscreen', enabled: false }),
    ).toMatchObject({ fullscreen: false });
  });
});
