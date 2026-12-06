import path from 'node:path';
import type { DeckSnapshot } from './types';

export function videoArtifactName(
  snapshot: DeckSnapshot,
  selection: { pageId?: string; occurrenceId?: string; includeCut?: boolean },
  exportId: string,
): string {
  let base = path.basename(snapshot.entry, path.extname(snapshot.entry));
  while (Buffer.byteLength(base) > 70) base = Array.from(base).slice(0, -1).join('');
  const scope =
    selection.pageId || selection.occurrenceId
      ? `-${(snapshot.pages[0]?.shortCode ?? 'page').slice(0, 16)}`
      : snapshot.presentationId
        ? `-${snapshot.presentationId.slice(0, 8)}`
        : '';
  return `${base}${scope}${selection.includeCut ? '-cut' : ''}-${exportId}.mp4`;
}
