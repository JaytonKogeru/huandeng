import type { PptdElement } from './types';
export function isRasterPaintLayer(element: PptdElement): boolean {
  if (
    element.elementType !== 'image' ||
    !element.sourceArtifact ||
    typeof element.sourceArtifact !== 'object'
  )
    return false;
  const source = element.sourceArtifact as Record<string, unknown>;
  return (
    source.kind === 'raster-paint' &&
    source.format === 'psd' &&
    typeof source.path === 'string' &&
    /^media\/imported\/[a-f0-9]{64}\.psd$/.test(source.path) &&
    typeof element.src === 'string' &&
    /^media\/imported\/[a-f0-9]{64}\.png$/.test(element.src)
  );
}

const ASSET_REVISION = /^sha256:[a-f0-9]{64}$/;
export function rasterPaintArtifact(element: PptdElement) {
  const a = element.sourceArtifact as Record<string, unknown> | undefined;
  if (
    element.elementType !== 'image' ||
    !a ||
    a.format !== 'psd' ||
    a.kind !== 'raster-paint' ||
    typeof a.revision !== 'string' ||
    typeof a.pngRevision !== 'string' ||
    !ASSET_REVISION.test(a.revision) ||
    !ASSET_REVISION.test(a.pngRevision) ||
    typeof a.path !== 'string' ||
    a.path !== `media/imported/${a.revision.slice(7)}.psd` ||
    element.src !== `media/imported/${a.pngRevision.slice(7)}.png`
  )
    return null;
  return {
    kind: 'raster-paint',
    format: 'psd',
    path: a.path,
    revision: a.revision,
    pngRevision: a.pngRevision,
  };
}
