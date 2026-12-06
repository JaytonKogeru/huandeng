import { describe, expect, it } from 'vitest';
import { translateUi } from '../../locale/huandeng';
import { composeCut } from '../../pptd/cut-sheet';
import { deckFixture } from '../../pptd/fixtures.test-utils';
import {
  cutAxisDestination,
  cutColumnWindow,
  cutIntentAllowed,
  cutRouteKey,
  cutWarningText,
  uniqueCutTrackTitle,
} from './pptd-cut-workbench';

describe('Cut Desk automatic track titles', () => {
  it('gives five new tracks independent names without changing other titles', () => {
    const existing = Object.freeze({ title: 'Lab notes' });
    const groups: { title: string }[] = [existing];
    for (let index = 0; index < 5; index++) {
      groups.push({ title: uniqueCutTrackTitle('Shape', 'Track', groups) });
    }
    expect(groups.map(({ title }) => title)).toEqual([
      'Lab notes',
      'Shape',
      'Shape 2',
      'Shape 3',
      'Shape 4',
      'Shape 5',
    ]);
    expect(groups[0]).toBe(existing);
  });

  it('preserves legacy duplicates, skips reserved titles, and uses the localized base', () => {
    const groups = ['Shape', 'Shape', ' shape 2 ', 'Shape 4'].map((title) => ({ title }));
    expect(uniqueCutTrackTitle('Shape', 'Track', groups)).toBe('Shape 3');
    expect(groups.map(({ title }) => title)).toEqual(['Shape', 'Shape', ' shape 2 ', 'Shape 4']);
    expect(uniqueCutTrackTitle('  ', '轨道', [{ title: '轨道' }])).toBe('轨道 2');
  });

  it('makes room for the suffix without splitting a Unicode character', () => {
    const prefix = 'a'.repeat(157);
    const title = `${prefix}🧪abc`;
    const firstTitle = `${prefix}🧪a`;
    expect(uniqueCutTrackTitle(title, 'Track', [])).toBe(firstTitle);
    expect(uniqueCutTrackTitle(title, 'Track', [{ title: firstTitle }])).toBe(`${prefix} 2`);
  });
});

describe('Cut Desk navigation', () => {
  it('bounds track columns at either end of a 2000-occurrence sequence', () => {
    expect(cutColumnWindow(2000, 0, 900, 124, 144)).toEqual({ start: 0, end: 9 });
    const end = cutColumnWindow(2000, 247244, 900, 124, 144);
    expect(end.end).toBe(2000);
    expect(end.end - end.start).toBeLessThan(12);
    expect(cutColumnWindow(0, 0, 900, 124, 144)).toEqual({ start: 0, end: 0 });
  });
  it('localizes missing anchors and unavailable assets without treating track names as message keys', () => {
    const zh: Parameters<typeof cutWarningText>[1] = (message, values) =>
      translateUi('zh-CN', message, values);
    const original = deckFixture();
    const cut = composeCut(original, {
      sequenceId: null,
      schemaVersion: 1,
      groups: [
        {
          id: 'group',
          title: 'Group $&',
          scope: { kind: 'range', from: 'missing', to: 'also-missing' },
          layers: [
            {
              id: 'mark',
              element: { elementId: 'mark', elementType: 'shape', bounds: [0, 0, 0.1, 0.1] },
            },
          ],
        },
      ],
    });
    const anchor = cut.diagnostics.find((item) => item.code === 'CUT_ANCHOR_MISSING');
    expect(anchor).toBeDefined();
    if (!anchor) throw Error('Missing diagnostic from real composition');
    expect(cutWarningText(anchor, zh)).toBe(
      '轨道「Group $&」的一个范围端点已不在当前页序。请重新选择端点。',
    );
    expect(
      cutWarningText(
        {
          code: 'CUT_ASSET_UNAVAILABLE',
          severity: 'warning',
          message: 'Cut asset is unavailable: media/样本.gif',
          path: 'media/样本.gif',
        },
        zh,
      ),
    ).toBe('轨道素材 media/样本.gif 不可用。请找回原件或替换素材。');
  });
  it('selects repeated appearances individually and keeps Main identities independent', () => {
    expect(cutRouteKey({ pageId: 'main' })).toBe('main');
    expect(cutRouteKey({ pageId: 'main', occurrenceId: 'talk:first:main' })).toBe(
      'talk:first:main',
    );
    expect(cutRouteKey({ pageId: 'main', occurrenceId: 'talk:return:main' })).toBe(
      'talk:return:main',
    );
  });

  it('uses bounded page-axis navigation with a selected position, not a document mutation', () => {
    const keys = ['first', 'second', 'return'];
    expect(cutAxisDestination(keys, 'first', 'ArrowLeft')).toBe('first');
    expect(cutAxisDestination(keys, 'first', 'ArrowRight')).toBe('second');
    expect(cutAxisDestination(keys, 'return', 'Home')).toBe('first');
    expect(cutAxisDestination(keys, 'first', 'End')).toBe('return');
    expect(cutAxisDestination(keys, 'return', 'Delete')).toBeNull();
    expect(cutAxisDestination([], undefined, 'ArrowRight')).toBeNull();
  });

  it('keeps repeated axis and global navigation anchored to the latest queued appearance', () => {
    const keys = ['shared-page-live', 'different-page', 'shared-page-pinned'];
    expect(cutAxisDestination(keys, keys[0], 'ArrowRight', keys[1])).toBe(keys[2]);
    expect(cutAxisDestination(keys, keys[0], 'PageUp', keys[2])).toBe(keys[1]);
    expect(cutAxisDestination(keys, keys[1], 'PageDown')).toBe(keys[2]);
    expect(cutAxisDestination(keys, keys[2], 'Home', keys[2])).toBe(keys[0]);
    expect(cutAxisDestination(keys, keys[1], 'ArrowLeft', 'removed')).toBe(keys[0]);
  });

  it('retains navigation and presentation but blocks Main document editing shortcuts', () => {
    expect(cutIntentAllowed({ type: 'present', fromCurrent: true })).toBe(true);
    expect(cutIntentAllowed({ type: 'focus-region', direction: 1 })).toBe(true);
    expect(cutIntentAllowed({ type: 'page-step', direction: 1 })).toBe(true);
    expect(cutIntentAllowed({ type: 'page-boundary', end: false })).toBe(true);
    expect(cutIntentAllowed({ type: 'remove-page' })).toBe(false);
    expect(cutIntentAllowed({ type: 'add-page' })).toBe(false);
    expect(cutIntentAllowed({ type: 'save' })).toBe(true);
    expect(cutIntentAllowed({ type: 'undo' })).toBe(true);
    expect(cutIntentAllowed({ type: 'redo' })).toBe(true);
    expect(cutIntentAllowed({ type: 'nudge', dx: 1, dy: 0 })).toBe(false);
  });
});
