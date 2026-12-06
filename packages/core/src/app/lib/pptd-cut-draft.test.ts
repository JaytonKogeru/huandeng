import { describe, expect, it } from 'vitest';
import type { CutGroup, CutSheet } from '../../pptd/cut-sheet';
import { CutOverlap, mergeCutDraft } from './pptd-cut-draft';

const group = (id: string, title = id): CutGroup => ({
  id,
  title,
  scope: { kind: 'all' },
  layers: [
    { id: 'shape', element: { elementId: 'shape', elementType: 'shape', bounds: [0, 0, 1, 1] } },
  ],
});
const sheet = (...groups: CutGroup[]): CutSheet => ({ schemaVersion: 1, sequenceId: null, groups });
const a = group('a'),
  b = group('b'),
  c = group('c');
const mine = { ...a, title: 'my edit' },
  theirs = { ...b, title: 'their edit' };
describe('merging a retained track draft', () => {
  it('updates just the touched track and preserves remote ordering, additions and other edits', () => {
    expect(mergeCutDraft({ base: sheet(a, b), next: sheet(mine, b) }, sheet(theirs, c, a))).toEqual(
      sheet(theirs, c, mine),
    );
  });
  it('retains remote changes when deleting a track, and does not resurrect remotely deleted untouched tracks', () => {
    expect(mergeCutDraft({ base: sheet(a, b), next: sheet(b) }, sheet(c, a, theirs))).toEqual(
      sheet(c, theirs),
    );
    expect(mergeCutDraft({ base: sheet(a, b), next: sheet(mine, b) }, sheet(a))).toEqual(
      sheet(mine),
    );
  });
  it('never silently overwrites a same-track edit, including a delete versus edit', () => {
    const remote = sheet({ ...a, title: 'other edit' });
    expect(() => mergeCutDraft({ base: sheet(a), next: sheet(mine) }, remote)).toThrow(CutOverlap);
    expect(() => mergeCutDraft({ base: sheet(a), next: sheet() }, remote)).toThrow(CutOverlap);
    expect(() => mergeCutDraft({ base: sheet(a), next: sheet(mine) }, sheet())).toThrow(CutOverlap);
  });
  it('treats an already accepted edit as settled, without a duplicate track', () => {
    expect(mergeCutDraft({ base: sheet(a), next: sheet(a, b) }, sheet(c, a, b))).toEqual(
      sheet(c, a, b),
    );
  });
  it('does not mutate the external sheet or transfer an edit to another sequence', () => {
    const remote = sheet(theirs, a);
    expect(() =>
      mergeCutDraft(
        { base: sheet(a, b), next: sheet(mine, b) },
        { ...remote, sequenceId: 'other' },
      ),
    ).toThrow();
    expect(remote.groups).toEqual([theirs, a]);
  });
});
