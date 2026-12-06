export async function prepareLocalVideo(file: File) {
  if (!file.size || file.size > 64 * 1024 * 1024 || !/\.mp4$/i.test(file.name))
    throw new Error('请选择小于 64 MiB 的 H.264 MP4 视频。');
  const source = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(
        () => finish(new Error('读取视频超时，请检查视频文件。')),
        20000,
      );
      const finish = (error?: Error) => {
        window.clearTimeout(timeout);
        video.onloadeddata = null;
        video.onerror = null;
        error ? reject(error) : resolve();
      };
      video.onerror = () => finish(new Error('无法解码视频。请使用 H.264 MP4。'));
      video.onloadeddata = () => finish();
      video.src = source;
    });
    if (
      !video.videoWidth ||
      !video.videoHeight ||
      !Number.isFinite(video.duration) ||
      video.duration <= 0
    )
      throw new Error('视频尺寸或时长无效。');
    if (video.duration > 0.1) {
      await new Promise<void>((resolve, reject) => {
        const timeout = window.setTimeout(() => finish(new Error('无法读取视频封面。')), 10000);
        const finish = (error?: Error) => {
          window.clearTimeout(timeout);
          video.onseeked = null;
          video.onerror = null;
          error ? reject(error) : resolve();
        };
        video.onseeked = () => finish();
        video.onerror = () => finish(new Error('无法读取视频封面。'));
        video.currentTime = Math.min(1, video.duration / 4);
      });
    }
    const canvas = document.createElement('canvas');
    const ratio = Math.min(1, 1280 / video.videoWidth, 720 / video.videoHeight);
    canvas.width = Math.max(1, Math.round(video.videoWidth * ratio));
    canvas.height = Math.max(1, Math.round(video.videoHeight * ratio));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法生成视频封面。');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const poster = {
      name: `${file.name}.poster.jpg`,
      base64: canvas.toDataURL('image/jpeg', 0.9).split(',')[1],
    };
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('无法读取视频文件。'));
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.readAsDataURL(file);
    });
    return { name: file.name, base64, poster };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(source);
  }
}
