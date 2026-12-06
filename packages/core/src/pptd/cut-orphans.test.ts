import { describe, expect, it } from 'vitest';
import { type CutSheet, readCutSheets } from './cut-sheet';
import { emptyStory } from './project-model';

const sheet = (sequenceId: string | null): CutSheet => ({
  schemaVersion: 1,
  sequenceId,
  groups: [],
});
describe('retained orphan Cut sheets', () => {
  const project = {
    schemaVersion: 1 as const,
    mainStory: emptyStory(),
    sections: [],
    presentations: Array.from({ length: 80 }, (_, index) => ({
      id: 'active-' + index,
      title: 'Talk',
      story: emptyStory(),
      items: [],
    })),
  };
  it('preserves eighty legacy orphans without consuming the active-sheet budget', () => {
    const cutSheets = [
      ...project.presentations.map((item) => sheet(item.id)),
      ...Array.from({ length: 80 }, (_, index) => sheet('orphan-' + index)),
    ];
    expect(readCutSheets({ project, cutSheets })).toEqual(cutSheets);
    expect(() => readCutSheets({ project, cutSheets: [...cutSheets, sheet(null)] })).toThrow();
    expect(() =>
      readCutSheets({
        project,
        cutSheets: [
          ...cutSheets.slice(0, 80),
          ...Array.from({ length: 81 }, (_, index) => sheet('old-' + index)),
        ],
      }),
    ).toThrow();
  });
  it('still validates orphan contents and rejects duplicate identities', () => {
    expect(() => readCutSheets({ project, cutSheets: [sheet('old'), sheet('old')] })).toThrow(
      'one cut sheet',
    );
    expect(() =>
      readCutSheets({
        project,
        cutSheets: [{ ...sheet('old'), schemaVersion: 99 } as unknown as CutSheet],
      }),
    ).toThrow();
    expect(() =>
      readCutSheets({
        cutSheets: Array.from({ length: 81 }, (_, index) => sheet('unknown-' + index)),
      }),
    ).toThrow();
  });
});
