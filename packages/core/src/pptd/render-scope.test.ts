import { describe, expect, it } from 'vitest';
import { parseRenderScope, requireRenderScope } from './render-scope';
import type { DeckSnapshot, PageSnapshot } from './types';

const scope = {
  deckId: 'deck',
  pageId: 'stable-page',
  pageRevision: `sha256:${'1'.repeat(64)}`,
  renderRevision: `sha256:${'2'.repeat(64)}`,
} as const;
const page = {
  pageId: scope.pageId,
  pageRevision: scope.pageRevision,
  renderRevision: scope.renderRevision,
  state: 'active',
} as PageSnapshot;
const snapshot = { deckId: scope.deckId, pages: [page] } as DeckSnapshot;

describe('saved slide preview scope', () => {
  it('allows a fully specified saved revision and returns the exact page object from the snapshot', () => {
    expect(requireRenderScope(snapshot, parseRenderScope(scope))).toBe(page);
  });
  it('fails closed for wrong deck, display labels, stale revisions and tombstones', () => {
    for (const changed of [
      { ...scope, deckId: 'other-deck' },
      { ...scope, pageId: 's1' },
      { ...scope, pageRevision: scope.renderRevision },
      { ...scope, renderRevision: scope.pageRevision },
    ]) {
      expect(() => requireRenderScope(snapshot, changed)).toThrow(
        expect.objectContaining({ code: 'REVISION_CONFLICT' }),
      );
    }
    expect(() =>
      requireRenderScope({ ...snapshot, pages: [{ ...page, state: 'tombstone' }] }, scope),
    ).toThrow(expect.objectContaining({ code: 'REVISION_CONFLICT' }));
  });
  it('rejects malformed preview scope rather than treating it as missing', () => {
    for (const invalid of [null, {}, { ...scope, renderRevision: 'no-hash' }]) {
      expect(() => parseRenderScope(invalid)).toThrow(
        expect.objectContaining({ code: 'INVALID_REQUEST' }),
      );
    }
  });
});
