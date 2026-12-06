import { type CutGroup, type CutSheet, cutSheetFor, validateCutSheet } from '../../pptd/cut-sheet';
import type { DeckSnapshot } from '../../pptd/types';
import { PptdClientError } from './pptd-backend';
import type { PptdDocumentClient } from './pptd-document';

export type CutDraft = {
  kind: 'huandeng-cut-draft';
  id: string;
  deckId: string;
  entry: string;
  base: CutSheet;
  next: CutSheet;
};

export function createCutDraft(source: DeckSnapshot, next: CutSheet): CutDraft {
  return {
    kind: 'huandeng-cut-draft',
    id: crypto.randomUUID(),
    deckId: source.deckId,
    entry: source.entry,
    base: cutSheetFor(source.metadata, next.sequenceId) ?? { ...next, groups: [] },
    next,
  };
}

export function cutDraftKey(source: Pick<DeckSnapshot, 'entry' | 'deckId'>) {
  return 'huandeng:cut-draft:v1:' + JSON.stringify([source.entry, source.deckId]);
}

export function readCutDraft(
  key: string,
  source: Pick<DeckSnapshot, 'entry' | 'deckId'>,
): CutDraft | null {
  const raw = sessionStorage.getItem(key);
  if (!raw) return null;
  const saved = JSON.parse(raw);
  if (
    saved.kind !== 'huandeng-cut-draft' ||
    typeof saved.id !== 'string' ||
    saved.deckId !== source.deckId ||
    saved.entry !== source.entry
  )
    throw new Error('The saved track draft belongs to another project.');
  const base = validateCutSheet(saved.base);
  const next = validateCutSheet(saved.next);
  if (base.sequenceId !== next.sequenceId)
    throw new Error('The saved track draft has different sequences.');
  return {
    kind: 'huandeng-cut-draft',
    id: saved.id,
    entry: source.entry,
    deckId: source.deckId,
    base,
    next,
  };
}

function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    !a ||
    !b ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (key) =>
        Object.hasOwn(b, key) &&
        same((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    )
  );
}

export class CutOverlap extends Error {
  constructor(
    readonly track: string,
    readonly trackId: string,
  ) {
    super('This track also changed in the saved version.');
  }
}

export function mergeCutDraft(draft: Pick<CutDraft, 'base' | 'next'>, latest?: CutSheet): CutSheet {
  const { base, next } = draft;
  if (base.sequenceId !== next.sequenceId || (latest && latest.sequenceId !== base.sequenceId))
    throw new Error('The selected sequence changed. Open the output again.');
  // The Desk keeps tracks in order; appending and removing do not reorder other authors' tracks.
  const byId = (items: CutGroup[]) => new Map(items.map((item) => [item.id, item]));
  const before = byId(base.groups);
  const after = byId(next.groups);
  const remote = latest?.groups ?? [];
  const saved = byId(remote);
  const edits = new Map<string, CutGroup | undefined>();
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(id),
      local = after.get(id),
      current = saved.get(id);
    if (same(old, local) || same(local, current)) continue;
    if (!same(old, current))
      throw new CutOverlap(current?.title ?? local?.title ?? old?.title ?? id, id);
    edits.set(id, local);
  }
  const groups = remote.flatMap((track) =>
    edits.has(track.id) ? (edits.get(track.id) ?? []) : track,
  );
  for (const track of next.groups)
    if (!saved.has(track.id) && edits.has(track.id)) groups.push(track);
  return { ...next, groups };
}

export async function saveCutDraft(client: PptdDocumentClient, draft: CutDraft) {
  await client.waitForPageSave();
  if (client.pendingFor(draft.id)) {
    const receipt = await client.retryPending();
    if (receipt) return receipt;
  }
  await client.flushAll();
  for (let attempt = 0; ; attempt++) {
    const current = client.getState().snapshot;
    if (!current || current.deckId !== draft.deckId || current.entry !== draft.entry)
      throw new Error('The saved track draft belongs to another project.');
    const sheet = mergeCutDraft(draft, cutSheetFor(current.metadata, draft.next.sequenceId));
    try {
      return await client.apply(
        [{ op: 'cut.replace', sheet }],
        { manifest: current.manifestRevision, metadata: current.metadataRevision },
        draft.id,
      );
    } catch (error) {
      // A definite 409 refreshes this client's snapshot. Retry at most once, with only our track changes.
      if (attempt || !(error instanceof PptdClientError) || error.code !== 'REVISION_CONFLICT')
        throw error;
    }
  }
}
