import { describe, expect, it } from 'vitest';
import {
  type CutGroup,
  type CutSheet,
  composeCut,
  cutOccurrenceId,
  cutSheetFor,
  cutSources,
  validateCutSheet,
} from './cut-sheet';
import { deckFixture } from './fixtures.test-utils';
import type { DeckSnapshot, PageSnapshot } from './types';

const image = {
  id: 'art',
  element: {
    elementId: 'art',
    elementType: 'image',
    bounds: [0.5, 0, 0.5, 0.5],
    src: 'media/shared.GIF',
  },
} satisfies CutGroup['layers'][number];

function sequence(): DeckSnapshot {
  const source = deckFixture([{ elementId: 'original', elementType: 'text' }]);
  const base = source.pages[0];
  source.pages = ['page-a', 'page-b', 'page-c', 'page-d'].map((pageId) => ({
    ...structuredClone(base),
    pageId,
    path: `pages/${pageId}.page`,
  }));
  return source;
}

function group(set: Partial<CutGroup> = {}): CutGroup {
  return { id: 'header', title: 'Shared header', scope: { kind: 'all' }, layers: [image], ...set };
}

function sheet(groups: CutGroup[], sequenceId: string | null = null): CutSheet {
  return { schemaVersion: 1, sequenceId, groups };
}

function overlay(page: PageSnapshot) {
  return page.data.elements.slice(1);
}

describe('cut sheet composition', () => {
  it('starts with clean section dividers unless the author explicitly includes one', () => {
    const input = sequence();
    input.pages[1].data.pageType = 'section';
    expect(composeCut(input, sheet([group()])).pages.map((page) => overlay(page).length)).toEqual([
      1, 0, 1, 1,
    ]);
    expect(
      composeCut(input, sheet([group({ includeDividers: true })])).pages.map(
        (page) => overlay(page).length,
      ),
    ).toEqual([1, 1, 1, 1]);
    expect(
      composeCut(
        input,
        sheet([group({ scope: { kind: 'pages', occurrenceIds: ['main:page-b'] } })]),
      ).pages.map((page) => overlay(page).length),
    ).toEqual([0, 1, 0, 0]);
  });
  it('keeps a group separate from the authored page and inherits each field independently', () => {
    const input = sequence();
    const shared = group({
      layers: [
        image,
        {
          id: 'number',
          binding: 'number',
          element: {
            elementId: 'number',
            elementType: 'text',
            bounds: [0, 0, 0.1, 0.1],
            content: { color: '#111111', fontSize: 14 },
          },
        },
      ],
      spans: [
        {
          id: 'part',
          from: 'main:page-b',
          to: 'main:page-c',
          layers: {
            art: { properties: { src: 'assets/part.png' } },
            number: { properties: { content: { color: '#aabbcc' } } },
          },
        },
      ],
      overrides: [
        {
          occurrenceId: 'main:page-c',
          layers: {
            art: { bounds: { x: 0.25 } },
            number: { properties: { content: { fontSize: 22 } } },
          },
        },
      ],
    });
    const before = structuredClone(input);
    const out = composeCut(input, sheet([shared]));
    expect(out.pages.map((p) => overlay(p)[0].src)).toEqual([
      'media/shared.GIF',
      'assets/part.png',
      'assets/part.png',
      'media/shared.GIF',
    ]);
    expect(overlay(out.pages[2])[0].bounds).toEqual([240, 0, 480, 270]);
    expect(out.pages.map((p) => overlay(p)[1].content?.text)).toEqual(['1', '2', '3', '4']);
    expect(overlay(out.pages[2])[1].content).toEqual({ text: '3', color: '#aabbcc', fontSize: 22 });
    expect(input).toEqual(before);
    expect(out.pages[2].pageRevision).toBe(before.pages[2].pageRevision);
    expect(out.pages[2].data.notes).toBe(before.pages[2].data.notes);
    expect(out.pages[2].data.elements[0]).toBe(input.pages[2].data.elements[0]);
    const reset = composeCut(input, sheet([{ ...shared, overrides: [] }]));
    expect(overlay(reset.pages[2])[0]).toMatchObject({
      src: 'assets/part.png',
      bounds: [480, 0, 480, 270],
    });
    const commonUpdate = composeCut(
      input,
      sheet([
        {
          ...shared,
          layers: [
            { ...image, element: { ...image.element, bounds: [0.1, 0, 0.5, 0.5] } },
            shared.layers[1],
          ],
        },
      ]),
    );
    expect(commonUpdate.pages.map((p) => overlay(p)[0].bounds?.[0])).toEqual([96, 96, 240, 96]);
  });

  it('holds a span to the same occurrence boundary after reordering and does not silently retarget missing anchors', () => {
    const input = sequence();
    const range = sheet([
      group({ scope: { kind: 'range', from: 'main:page-b', to: 'main:page-d' } }),
    ]);
    expect(composeCut(input, range).pages.map((p) => overlay(p).length)).toEqual([0, 1, 1, 1]);
    input.pages = [input.pages[3], input.pages[2], input.pages[1], input.pages[0]];
    expect(composeCut(input, range).pages.map((p) => overlay(p).length)).toEqual([1, 1, 1, 0]);
    input.pages.shift();
    const invalid = composeCut(input, range);
    expect(invalid.pages.every((p) => overlay(p).length === 0)).toBe(true);
    expect(invalid.diagnostics.some((d) => d.code === 'CUT_ANCHOR_MISSING')).toBe(true);
  });

  it('targets distinct appearances of the same pinned or live page without altering that reference', () => {
    const input = sequence();
    const base = input.pages[0];
    input.presentationId = 'lab';
    input.pages = [
      {
        ...base,
        occurrenceId: 'lab:item-a:page-a',
        versionId: 'checkpoint:one',
        presentationNotes: 'Pinned notes',
      },
      { ...base, occurrenceId: 'lab:item-b:page-a', presentationNotes: 'Live notes' },
    ];
    const cut = sheet(
      [group({ scope: { kind: 'pages', occurrenceIds: ['lab:item-a:page-a'] } })],
      'lab',
    );
    expect(cutOccurrenceId(input.pages[1])).toBe('lab:item-b:page-a');
    const out = composeCut(input, cut);
    expect(out.pages.map((p) => overlay(p).length)).toEqual([1, 0]);
    expect(out.pages[0]).toMatchObject({
      versionId: 'checkpoint:one',
      presentationNotes: 'Pinned notes',
    });
    expect(out.pages[1].presentationNotes).toBe('Live notes');
    expect(composeCut(input, sheet([group()]))).toBe(input);
  });

  it('keeps hidden anchors addressable but numbers only the audience-visible sequence by default', () => {
    const input = sequence();
    input.pages[1].metadata.hidden = true;
    const number: CutGroup['layers'][number] = {
      id: 'number',
      binding: 'fraction',
      element: { elementId: 'number', elementType: 'text', bounds: [0, 0, 0.25, 0.25] },
    };
    const cut = sheet([
      group({ layers: [number], scope: { kind: 'range', from: 'main:page-b', to: 'main:page-d' } }),
    ]);
    expect(composeCut(input, cut).pages.map((p) => overlay(p)[0]?.content?.text)).toEqual([
      undefined,
      undefined,
      '2 / 3',
      '3 / 3',
    ]);
    expect(
      composeCut(input, cut, { includeHidden: true }).pages.map(
        (p) => overlay(p)[0]?.content?.text,
      ),
    ).toEqual([undefined, '2 / 4', '3 / 4', '4 / 4']);
    const preview = composeCut(input, cut, { onlyOccurrences: new Set(['main:page-d']) });
    expect(preview.pages[2]).toBe(input.pages[2]);
    expect(overlay(preview.pages[3])[0]?.content?.text).toBe('3 / 3');
  });

  it('finds only the requested cut sheet and counts image usage from shared, span, and occurrence', () => {
    const input = sequence();
    const main = sheet([
      group({
        spans: [
          {
            id: 'span',
            from: 'main:page-a',
            to: 'main:page-b',
            layers: { art: { properties: { src: 'assets/span.png' } } },
          },
        ],
        overrides: [
          {
            occurrenceId: 'main:page-a',
            layers: { art: { properties: { src: 'assets/local.gif' } } },
          },
        ],
      }),
    ]);
    input.metadata.cutSheets = [main, sheet([], 'lab')];
    expect(cutSheetFor(input.metadata, null)).toEqual(main);
    expect(cutSheetFor(input.metadata, 'lab')?.groups).toEqual([]);
    expect(cutSheetFor(input.metadata, 'other')).toBeUndefined();
    expect([...cutSources(input.metadata)].sort()).toEqual([
      'assets/local.gif',
      'assets/span.png',
      'media/shared.GIF',
    ]);
  });

  it('never overwrites an authored element identity when adding projected layers', () => {
    const input = sequence();
    const cut = sheet([group()]);
    const projectedId = overlay(composeCut(input, cut).pages[0])[0].elementId;
    input.pages[0].data.elements[0].elementId = projectedId;
    const rendered = composeCut(input, cut).pages[0];
    expect(rendered.data.elements).toHaveLength(2);
    expect(new Set(rendered.data.elements.map((e) => e.elementId)).size).toBe(2);
  });
});

describe('cut sheet validation', () => {
  it('round trips a supported sheet without stripping shared or page-local data', () => {
    const value = sheet([
      group({ overrides: [{ occurrenceId: 'main:page-a', layers: { art: { hidden: true } } }] }),
    ]);
    expect(validateCutSheet(value)).toEqual(value);
  });

  it('rejects invalid geometry, remote references and unbound local override IDs', () => {
    const cases = [
      sheet([
        group({ layers: [{ ...image, element: { ...image.element, bounds: [0, 0, -1, 1] } }] }),
      ]),
      sheet([
        group({
          layers: [{ ...image, element: { ...image.element, src: 'https://example.com/foo.gif' } }],
        }),
      ]),
      sheet([
        group({ layers: [{ ...image, element: { ...image.element, src: '../outside.png' } }] }),
      ]),
      sheet([
        group({ overrides: [{ occurrenceId: 'main:page-a', layers: { typo: { hidden: true } } }] }),
      ]),
      sheet([group(), group()]),
    ];
    for (const value of cases) expect(() => validateCutSheet(value)).toThrow();
  });

  it('preserves native media properties instead of adding a cut-only file format', () => {
    const native = {
      id: 'clip',
      element: {
        elementId: 'video-1',
        elementType: 'video',
        bounds: [0, 0, 1, 1],
        src: 'media/local.mp4',
        playback: { muted: true },
        poster: { src: 'media/poster.png' },
      },
    } satisfies CutGroup['layers'][number];
    const value = validateCutSheet(sheet([group({ layers: [native] })]));
    expect(value.groups[0].layers).toEqual([native]);
    const input = sequence();
    expect(overlay(composeCut(input, value).pages[0])[0]).toMatchObject({
      elementType: 'video',
      src: 'media/local.mp4',
      playback: { muted: true },
    });
  });

  it('keeps ordinary figure citations while resolving only project material as dependencies', () => {
    const withCitation = {
      ...image,
      element: {
        ...image.element,
        src: './media/shared.GIF',
        citation: { url: 'https://example.org/figure' },
      },
    };
    const value = validateCutSheet(sheet([group({ layers: [withCitation] })]));
    expect(value.groups[0].layers[0].element).toMatchObject({
      src: 'media/shared.GIF',
      citation: { url: 'https://example.org/figure' },
    });
    expect([...cutSources({ cutSheets: [value] } as DeckSnapshot['metadata'])]).toEqual([
      'media/shared.GIF',
    ]);
  });
});
