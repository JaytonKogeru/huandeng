import { createHash } from 'node:crypto';

type Revision = `sha256:${string}`;
export type PreviewScope = {
  deckId: string;
  pageId: string;
  pageRevision: Revision;
  renderRevision: Revision;
};
type Client = {
  url: string;
  request<T>(endpoint: string, body?: unknown): Promise<T>;
  authorizationHeaders(): Promise<Record<string, string>>;
};
function stale() {
  return Object.assign(new Error('This slide changed. Re-pair to its latest saved preview.'), {
    code: 'REVISION_CONFLICT',
    status: 409,
  });
}
type PreviewJob = {
  url: string;
  previewReceipt?: PreviewScope & { pngRevision: Revision; renderMode?: 'native-only' };
};
/** Local broker verifies scope and bytes attested by the export job. */
export async function readSlidePreview(client: Client, scope: PreviewScope) {
  const job = await client.request<PreviewJob>('/render', { previewScope: scope });
  return readSlidePreviewReceipt(client, scope, job);
}
export async function readSlidePreviewReceipt(
  client: Client,
  scope: PreviewScope,
  job: PreviewJob,
  mode?: 'native-only',
) {
  const receipt = job.previewReceipt;
  if (
    !receipt ||
    receipt.renderMode !== mode ||
    Object.keys(scope).some(
      (key) => scope[key as keyof PreviewScope] !== receipt[key as keyof PreviewScope],
    )
  )
    throw stale();
  const url = new URL(job.url, client.url);
  if (
    url.origin !== new URL(client.url).origin ||
    url.username ||
    url.password ||
    !/^\/__pptd\/exports\/[^/]+\/download$/u.test(url.pathname)
  )
    throw new Error('Unexpected local preview job URL');
  const response = await fetch(url, {
    headers: await client.authorizationHeaders(),
    redirect: 'error',
  });
  if (!response.ok || !(response.headers.get('content-type') ?? '').startsWith('image/png'))
    throw new Error('Preview unavailable');
  const max = 32 * 1024 * 1024;
  if (Number(response.headers.get('content-length')) > max)
    throw new Error('Preview exceeds size limit');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Preview was empty');
  const pieces: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new Error('Preview exceeds size limit');
    }
    pieces.push(value);
  }
  const png = Buffer.concat(pieces);
  if (png.length < 24 || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')
    throw new Error('Renderer returned invalid PNG');
  const sha256 = `sha256:${createHash('sha256').update(png).digest('hex')}`;
  if (sha256 !== receipt.pngRevision) throw new Error('Preview bytes do not match their receipt');
  return {
    png,
    scope: { ...scope },
    sha256,
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
  };
}
