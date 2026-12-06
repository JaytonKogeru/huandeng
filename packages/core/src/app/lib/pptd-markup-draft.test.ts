import { describe, expect, it } from 'vitest';
import type { SlideReviewAnnotation } from '../../pptd/types';
import { acknowledgeMarkupDraft } from './pptd-markup-draft';

const revision = ('sha256:' + 'a'.repeat(64)) as SlideReviewAnnotation['pageRevision'];
const saved = {
  pageRevision: ('sha256:' + 'b'.repeat(64)) as typeof revision,
  renderRevision: revision,
};
const submitted: SlideReviewAnnotation = {
  id: 'mark',
  points: [
    [0, 0],
    [1, 1],
  ],
  note: 'at save',
  pageRevision: revision,
  renderRevision: revision,
};

describe('markup save acknowledgement', () => {
  it('keeps newer text at the original slide scope after a delayed metadata save', () => {
    const later = { ...submitted, note: 'typed while saving' };
    const next = acknowledgeMarkupDraft({ page: later }, 'page', submitted);
    expect(next.page.note).toBe('typed while saving');
    expect(next.page.pageRevision).toBe(revision);
    expect(next.page.renderRevision).toBe(revision);
    expect(submitted.note).toBe('at save');
  });
  it('clears only the exact acknowledged draft, leaving other pages and replacement drafts intact', () => {
    const other = { ...submitted, id: 'other' };
    expect(acknowledgeMarkupDraft({ page: submitted, other }, 'page', submitted)).toEqual({
      other,
    });
    const replacement = { page: other };
    expect(acknowledgeMarkupDraft(replacement, 'page', submitted)).toBe(replacement);
  });
  it('does not rebase a draft already bound to a different page revision', () => {
    const current = { ...submitted, ...saved };
    const next = acknowledgeMarkupDraft({ page: current }, 'page', submitted);
    expect(next.page).toBe(current);
  });
});
