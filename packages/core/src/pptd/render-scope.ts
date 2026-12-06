import { type DeckSnapshot, type PageSnapshot, PptdError, type Revision } from './types';

export type RenderScope = {
  deckId: string;
  pageId: string;
  pageRevision: Revision;
  renderRevision: Revision;
};

export function parseRenderScope(value: unknown): RenderScope {
  const scope = value as Partial<RenderScope> | null;
  if (
    !scope ||
    typeof scope !== 'object' ||
    typeof scope.deckId !== 'string' ||
    !scope.deckId ||
    typeof scope.pageId !== 'string' ||
    !scope.pageId ||
    typeof scope.pageRevision !== 'string' ||
    !/^sha256:[0-9a-f]{64}$/u.test(scope.pageRevision) ||
    typeof scope.renderRevision !== 'string' ||
    !/^sha256:[0-9a-f]{64}$/u.test(scope.renderRevision)
  )
    throw new PptdError('INVALID_REQUEST', 'Invalid saved slide render scope.');
  return {
    deckId: scope.deckId,
    pageId: scope.pageId,
    pageRevision: scope.pageRevision,
    renderRevision: scope.renderRevision,
  };
}

/** The same exact page object is used as the only page of the frozen preview job. */
export function requireRenderScope(snapshot: DeckSnapshot, scope: RenderScope): PageSnapshot {
  const page = snapshot.pages.find(
    (item) => item.pageId === scope.pageId && item.state === 'active',
  );
  if (
    snapshot.deckId !== scope.deckId ||
    !page ||
    page.pageRevision !== scope.pageRevision ||
    page.renderRevision !== scope.renderRevision
  )
    throw new PptdError(
      'REVISION_CONFLICT',
      'The saved slide changed since this preview was paired.',
    );
  return page;
}
