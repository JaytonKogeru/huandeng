import { createHash, randomUUID } from 'node:crypto';
import { persistImportedAsset, validatePng } from './asset-import';
import { readProjectAsset } from './export-environment';
import { imageDimensions } from './export-images';
import { paintCanvasSize } from './paint-canvas-size';
import { hashBytes } from './persistence';
import { rasterPaintArtifact } from './raster-paint-layer';
import type { PptdStore } from './store';
import { PptdError, type TransactionRequest } from './types';

const PNG_MAX = 8 * 1024 * 1024;
const PSD_MAX = 16 * 1024 * 1024;
const REV = /^sha256:[a-f0-9]{64}$/;
const ID = /^[\w.-]{1,128}$/;
function invalid(message: string): never {
  throw new PptdError('INVALID_REQUEST', message);
}
function id(value: unknown) {
  if (typeof value !== 'string' || !ID.test(value)) invalid('Invalid page or artwork identifier.');
  return value;
}
function inputBytes(value: unknown, max: number) {
  if (typeof value !== 'string' || value.length > 4 * Math.ceil(max / 3) || !value.length)
    invalid('Artwork bytes are missing or too large.');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > max || bytes.toString('base64') !== value)
    invalid('Expected canonical base64 artwork bytes.');
  return bytes;
}
function psdSize(bytes: Buffer) {
  if (
    bytes.length < 40 ||
    bytes.toString('ascii', 0, 4) !== '8BPS' ||
    bytes.readUInt16BE(4) !== 1 ||
    bytes.subarray(6, 12).some((n) => n !== 0) ||
    ![3, 4].includes(bytes.readUInt16BE(12)) ||
    bytes.readUInt16BE(22) !== 8 ||
    bytes.readUInt16BE(24) !== 3
  )
    invalid('Expected an 8-bit RGB PSD.');
  const width = bytes.readUInt32BE(18),
    height = bytes.readUInt32BE(14);
  if (!width || !height || width > 4096 || height > 4096 || width * height > 8_388_608)
    invalid('PSD canvas dimensions exceed limit.');
  let cursor = 26;
  for (let i = 0; i < 3; i++) {
    if (cursor + 4 > bytes.length) invalid('Incomplete PSD sections.');
    cursor += 4 + bytes.readUInt32BE(cursor);
  }
  if (cursor + 2 >= bytes.length || bytes.readUInt16BE(cursor) > 3)
    invalid('Incomplete PSD image data.');
  return { width, height };
}
function scope(store: PptdStore, pageId: unknown, elementId: unknown) {
  const snapshot = store.getSnapshot(),
    key = id(pageId);
  const page = snapshot.pages.find((p) => p.pageId === key && p.state === 'active');
  if (!page) invalid('Artwork page is not active.');
  const owned = page.data.elements.filter((e) => rasterPaintArtifact(e));
  if (owned.length > 1) invalid('Multiple paint objects are not supported on this page.');
  const existing = owned[0];
  if (
    elementId !== undefined &&
    elementId !== null &&
    (!existing || existing.elementId !== id(elementId))
  )
    invalid('The selected object is not the paint layer for this page.');
  return { snapshot, page, existing };
}
export async function readRasterArt(
  root: string,
  store: PptdStore,
  pageId: unknown,
  elementId: unknown,
) {
  const { existing, page } = scope(store, pageId, elementId),
    sourceArtifact = existing && rasterPaintArtifact(existing);
  if (!existing || !sourceArtifact) return { pageRevision: page.pageRevision, artwork: null };
  const bytes = await readProjectAsset(root, sourceArtifact.path);
  if (bytes.length > PSD_MAX || hashBytes(bytes) !== sourceArtifact.revision)
    throw new PptdError('REVISION_CONFLICT', 'Source PSD was changed on disk.');
  psdSize(bytes);
  return {
    pageRevision: page.pageRevision,
    artwork: { elementId: existing.elementId, sourceArtifact, psd: bytes.toString('base64') },
  };
}
type BoundRasterSave = {
  renderRevision: string;
  stillPaired: () => boolean;
};

async function commitRasterArt(
  root: string,
  store: PptdStore,
  body: Record<string, unknown>,
  requestId: string,
  guard?: BoundRasterSave,
) {
  const completed = await store.completedTransaction(requestId);
  if (completed) {
    const { request, result } = completed;
    const operation = request.operations[0];
    const saved =
      operation?.op === 'element.patch'
        ? operation.set
        : operation?.op === 'element.add'
          ? operation.element
          : undefined;
    const artifact = saved?.sourceArtifact as Record<string, unknown> | undefined;
    const originalElementId = operation?.op === 'element.patch' ? operation.elementId : null;
    if (
      request.actor !== 'huandeng-editor' ||
      request.operations.length !== 1 ||
      !operation ||
      !('pageId' in operation) ||
      operation.pageId !== body.pageId ||
      request.expected.pages?.[operation.pageId] !== body.pageRevision ||
      originalElementId !== (body.elementId ?? null) ||
      artifact?.kind !== 'raster-paint' ||
      artifact.format !== 'psd' ||
      artifact.revision !== hashBytes(inputBytes(body.psd, PSD_MAX)) ||
      artifact.pngRevision !== hashBytes(inputBytes(body.png, PNG_MAX))
    )
      throw new PptdError('REQUEST_ID_REUSE', 'This request ID belongs to another artwork save.');
    // Client identity is routing metadata. A fresh renderer can acknowledge the same saved art.
    return result;
  }
  const { snapshot, page, existing } = scope(store, body.pageId, body.elementId);
  if (!snapshot.writable) throw new PptdError('READ_ONLY', 'This project is read-only.');
  if (typeof body.pageRevision !== 'string' || !REV.test(body.pageRevision))
    invalid('An expected page revision is required.');
  if (page.pageRevision !== body.pageRevision)
    throw new PptdError(
      'REVISION_CONFLICT',
      'Artwork changed; reopen the active page before saving.',
    );
  if (guard && page.renderRevision !== guard.renderRevision)
    throw new PptdError(
      'REVISION_CONFLICT',
      'The visible slide changed before artwork could be saved.',
    );
  const originClientId = body.originClientId === undefined ? undefined : id(body.originClientId);
  const png = inputBytes(body.png, PNG_MAX),
    psd = inputBytes(body.psd, PSD_MAX);
  if (!png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    invalid('Expected a PNG preview.');
  validatePng(png);
  const dims = imageDimensions(png, 'png'),
    psdDims = psdSize(psd);
  if (!dims || dims.width !== psdDims.width || dims.height !== psdDims.height)
    invalid('PNG and PSD dimensions do not match.');
  if (guard) {
    const [width, height] = paintCanvasSize(snapshot.size);
    if (psdDims.width !== width || psdDims.height !== height)
      invalid('Artwork dimensions do not match this slide canvas.');
  }
  const [preview, source] = await Promise.all([
    persistImportedAsset(root, png, 'png'),
    persistImportedAsset(root, psd, 'psd'),
  ]);
  const set = {
    src: preview.path,
    sourceArtifact: {
      kind: 'raster-paint',
      format: 'psd',
      path: source.path,
      revision: source.revision,
      pngRevision: preview.revision,
    },
  };
  const transaction: TransactionRequest = {
    requestId,
    ...(originClientId ? { originClientId } : {}),
    actor: 'huandeng-editor',
    deckId: snapshot.deckId,
    expected: { pages: { [page.pageId]: page.pageRevision }, manifest: snapshot.manifestRevision },
    operations: [
      existing
        ? { op: 'element.patch', pageId: page.pageId, elementId: existing.elementId, set }
        : {
            op: 'element.add',
            pageId: page.pageId,
            element: {
              elementId: 'paint-' + requestId,
              elementType: 'image',
              bounds: [0, 0, snapshot.size[0], snapshot.size[1]],
              fit: { mode: 'contain' },
              ...set,
            },
          },
    ],
  };

  if (!guard) return store.commit(transaction);
  const reviewed = await store.previewForReview(transaction);
  const basedOn = reviewed.before.pages.find((item) => item.pageId === page.pageId);
  if (
    !basedOn ||
    basedOn.pageRevision !== page.pageRevision ||
    basedOn.renderRevision !== guard.renderRevision
  )
    throw new PptdError(
      'REVISION_CONFLICT',
      'The visible slide changed before artwork could be saved.',
    );
  if (!guard.stillPaired())
    throw new PptdError('INVALID_REQUEST', 'The tablet pairing ended before the save.');
  return store.commitReviewed(transaction, reviewed.preview.previewHash, {
    ...reviewed.guard,
    pages: {
      ...reviewed.guard.pages,
      [basedOn.pageId]: {
        pageRevision: basedOn.pageRevision,
        renderRevision: basedOn.renderRevision,
      },
    },
    assets: { ...reviewed.guard.assets, ...basedOn.assetRevisions },
  });
}

const retries = new WeakMap<
  PptdStore,
  Map<string, { fingerprint: string; result: ReturnType<typeof commitRasterArt> }>
>();

export function saveRasterArt(
  root: string,
  store: PptdStore,
  body: Record<string, unknown>,
  guard?: BoundRasterSave,
) {
  const requestId = body.requestId === undefined ? randomUUID() : id(body.requestId);
  if (body.requestId === undefined) return commitRasterArt(root, store, body, requestId, guard);
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        body.pageId,
        body.elementId,
        body.pageRevision,
        guard?.renderRevision,
        body.png,
        body.psd,
      ]),
    )
    .digest('hex');
  let recent = retries.get(store);
  if (!recent) {
    recent = new Map();
    retries.set(store, recent);
  }
  const existing = recent.get(requestId);
  if (existing) {
    if (existing.fingerprint !== fingerprint)
      throw new PptdError('REQUEST_ID_REUSE', 'This request ID belongs to another artwork save.');
    return existing.result;
  }
  const result = commitRasterArt(root, store, body, requestId, guard);
  if (recent.size >= 8) {
    const oldest = recent.keys().next().value;
    if (oldest) recent.delete(oldest);
  }
  recent.set(requestId, { fingerprint, result });
  void result.catch(() => {
    if (recent?.get(requestId)?.result === result) recent.delete(requestId);
  });
  return result;
}
