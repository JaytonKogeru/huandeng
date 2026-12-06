import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  cutExportFingerprints,
  cutExportSheet,
  FIRST_CUT_GIF,
  FOREGROUND_GIF,
  REPEATED_GIF,
  SECOND_CUT_GIF,
} from './cut-export.test-utils';
import { buildPptdPptx } from './export';
import { deckFixture } from './fixtures.test-utils';
import { prepareStaticExportSnapshot } from './runtime-export';
import type { PageSnapshot } from './types';
import { assertVideoAsset } from './video-encoder';

function sourceFixture() {
  const source = deckFixture([
    {
      elementId: 'title',
      elementType: 'text',
      bounds: [60, 40, 500, 80],
      content: { text: 'Original title', fontSize: 42, color: '#202030' },
    },
  ]);
  const live = { ...source.pages[0], occurrenceId: 'live-one' };
  const hidden = {
    ...structuredClone(live),
    pageId: 'hidden-page',
    shortCode: 'H1DD',
    occurrenceId: 'hidden-one',
    metadata: { ...live.metadata, hidden: true },
  };
  const pinned = {
    ...structuredClone(live),
    occurrenceId: 'pin-two',
    versionId: 'checkpoint:pinned',
    presentationNotes: 'Only pinned notes',
    data: { ...structuredClone(live.data), notes: 'Only pinned notes' },
  };
  source.presentationId = 'collection';
  source.pages = [live, hidden, pinned];
  source.metadata.cutSheets = [cutExportSheet(source, 'collection', pinned.occurrenceId)];
  return cutExportFingerprints(source);
}

function foreground(page: PageSnapshot) {
  return page.data.elements.slice(1);
}

describe('cut export snapshot', () => {
  it('rejects page, occurrence and version options on collection-only PDF/PPTX exports', () => {
    const source = sourceFixture();
    const scopes = [
      { pageId: source.pages[2].pageId },
      { occurrenceId: 'pin-two' },
      { expectedVersionId: 'checkpoint:old' },
      { expectedVersionId: null },
    ];
    for (const format of ['pdf', 'pptx'] as const) {
      for (const scope of scopes) {
        expect(() => prepareStaticExportSnapshot(source, { format, ...scope })).toThrow(
          'PDF/PPTX export the complete selected sequence',
        );
      }
      expect(
        prepareStaticExportSnapshot(source, { format, includeCut: true }).frozen.pages,
      ).toHaveLength(2);
    }
  });

  it('requires a real Presentation occurrence for an explicit live-version precondition', () => {
    const source = sourceFixture();
    delete source.presentationId;
    expect(() =>
      prepareStaticExportSnapshot(source, {
        format: 'png',
        pageId: source.pages[0].pageId,
        expectedVersionId: null,
      }),
    ).toThrow('Select an exact Presentation occurrence');
  });

  it('resolves UUID, short-code and legacy label before checking an exact pinned or live appearance', () => {
    const source = sourceFixture();
    source.pages[0].metadata.label = 'S01';
    source.pages[2].metadata.label = 'S01';
    for (const pageId of [
      source.pages[0].pageId,
      String(source.pages[0].shortCode).toLowerCase(),
      's01',
    ]) {
      const pinned = prepareStaticExportSnapshot(source, {
        format: 'png',
        pageId,
        occurrenceId: 'pin-two',
        expectedVersionId: 'checkpoint:pinned',
        includeCut: true,
      }).frozen;
      expect(pinned.pages[0].versionId).toBe('checkpoint:pinned');
      const live = prepareStaticExportSnapshot(source, {
        format: 'png',
        pageId,
        occurrenceId: 'live-one',
        expectedVersionId: null,
      }).frozen;
      expect(live.pages[0].occurrenceId).toBe('live-one');
    }
  });

  it('rejects contradictory page and occurrence identities with or without a version precondition', () => {
    const source = sourceFixture();
    for (const expectedVersionId of [undefined, 'checkpoint:pinned']) {
      expect(() =>
        prepareStaticExportSnapshot(source, {
          format: 'png',
          pageId: 'hidden-page',
          occurrenceId: 'pin-two',
          expectedVersionId,
        }),
      ).toThrow('occurrence does not belong');
    }
  });

  it('requires occurrenceId for a page that appears more than once instead of rendering the first match', () => {
    const source = sourceFixture();
    for (const pageId of [source.pages[0].pageId, String(source.pages[0].shortCode)]) {
      expect(() => prepareStaticExportSnapshot(source, { format: 'png', pageId })).toThrow(
        'Supply occurrenceId',
      );
    }
    const main = deckFixture();
    expect(
      prepareStaticExportSnapshot(main, {
        format: 'png',
        pageId: String(main.pages[0].shortCode).toLowerCase(),
      }).frozen.pages[0].pageId,
    ).toBe(main.pages[0].pageId);
    expect(prepareStaticExportSnapshot(main, { format: 'png' }).frozen.pages).toHaveLength(1);
  });

  it('rejects an ambiguous alias or duplicated occurrence identity before rendering', () => {
    const source = sourceFixture();
    source.pages[1].shortCode = source.pages[0].shortCode;
    expect(() =>
      prepareStaticExportSnapshot(source, {
        format: 'png',
        pageId: String(source.pages[0].shortCode),
        occurrenceId: 'pin-two',
      }),
    ).toThrow('alias identifies more than one page');
    source.pages[1].shortCode = 'H1DD';
    source.pages[1].occurrenceId = 'pin-two';
    expect(() =>
      prepareStaticExportSnapshot(source, { format: 'png', occurrenceId: 'pin-two' }),
    ).toThrow('duplicate occurrence identities');
  });

  it('selects an exact pinned occurrence after composing the full visible sequence', () => {
    const source = sourceFixture();
    const before = structuredClone(source);
    const png = prepareStaticExportSnapshot(source, {
      format: 'png',
      includeCut: true,
      occurrenceId: 'pin-two',
    }).frozen;
    const pdf = prepareStaticExportSnapshot(source, { format: 'pdf', includeCut: true }).frozen;
    expect(png.pages).toEqual([pdf.pages[1]]);
    expect(pdf.pages.map((page) => page.occurrenceId)).toEqual(['live-one', 'pin-two']);
    expect(foreground(pdf.pages[0]).map((object) => object.src ?? object.content?.text)).toEqual([
      FOREGROUND_GIF,
      '1 / 2',
    ]);
    expect(foreground(png.pages[0]).map((object) => object.src ?? object.content?.text)).toEqual([
      REPEATED_GIF,
      '2 / 2',
    ]);
    expect(png.pages[0]).toMatchObject({
      versionId: 'checkpoint:pinned',
      pageRevision: source.pages[2].pageRevision,
      presentationNotes: 'Only pinned notes',
      assetRevisions: { [REPEATED_GIF]: source.cutAssetRevisions?.[REPEATED_GIF] },
    });
    expect(png.pages[0].renderRevision).not.toBe(source.pages[2].renderRevision);
    expect(png.pages[0].renderRevision).toMatch(/^sha256:[a-f\d]{64}$/);
    expect(source).toEqual(before);
  });

  it('stops a single-page export if the exact appearance was re-pinned after selection', () => {
    const source = sourceFixture();
    const target = {
      format: 'png' as const,
      pageId: source.pages[2].pageId,
      occurrenceId: 'pin-two',
      expectedVersionId: 'checkpoint:pinned',
      includeCut: true,
    };
    expect(prepareStaticExportSnapshot(source, target).frozen.pages[0]?.versionId).toBe(
      'checkpoint:pinned',
    );
    expect(() =>
      prepareStaticExportSnapshot(source, { ...target, expectedVersionId: null }),
    ).toThrow('The selected slide version changed.');
    expect(() =>
      prepareStaticExportSnapshot(source, { ...target, expectedVersionId: 'checkpoint:old' }),
    ).toThrow('The selected slide version changed.');
    expect(() =>
      prepareStaticExportSnapshot(source, { ...target, occurrenceId: 'another-occurrence' }),
    ).toThrow('The selected slide version changed.');
  });

  it('includes hidden pages only when requested for a collection and preserves ordinary explicit hidden PNG', () => {
    const source = sourceFixture();
    const { frozen } = prepareStaticExportSnapshot(source, {
      format: 'pdf',
      includeHidden: true,
      includeCut: true,
    });
    expect(frozen.pages.map((page) => foreground(page)[1].content?.text)).toEqual([
      '1 / 3',
      '2 / 3',
      '3 / 3',
    ]);
    expect(
      prepareStaticExportSnapshot(source, { format: 'png', pageId: 'hidden-page' }).frozen.pages,
    ).toEqual([source.pages[1]]);
    const hiddenSource = prepareStaticExportSnapshot(source, {
      format: 'png',
      pageId: 'hidden-page',
      includeCut: true,
    }).frozen.pages[0];
    expect(hiddenSource.pageId).toBe('hidden-page');
    expect(foreground(hiddenSource)).toEqual([]);
    const hiddenComposition = prepareStaticExportSnapshot(source, {
      format: 'png',
      pageId: 'hidden-page',
      includeCut: true,
      includeHidden: true,
    }).frozen.pages[0];
    expect(hiddenComposition.pageId).toBe('hidden-page');
    expect(foreground(hiddenComposition)).toHaveLength(2);
    expect(foreground(hiddenComposition)[1].content?.text).toBe('2 / 3');
    expect(
      prepareStaticExportSnapshot(source, { format: 'pptx' }).frozen.pages.map(foreground),
    ).toEqual([[], []]);
  });

  it('protects the exact saved-page scope from the Cut Desk overlay', () => {
    const source = sourceFixture();
    delete source.presentationId;
    const { deckId, pages } = source;
    const { pageId, pageRevision, renderRevision } = pages[0];
    const previewScope = { deckId, pageId, pageRevision, renderRevision };
    const ordinary = prepareStaticExportSnapshot(source, {
      format: 'png',
      previewScope,
      companionNativeReference: true,
    });
    expect(ordinary.previewScope).toEqual(previewScope);
    expect(ordinary.frozen.pages).toEqual([pages[0]]);
    expect(() =>
      prepareStaticExportSnapshot(source, { format: 'png', previewScope, includeCut: true }),
    ).toThrow('Exact saved-page previews');
  });

  it('writes native pictures with exact original GIF bytes and excludes GIF from the existing MP4 lane', async () => {
    const source = sourceFixture();
    const { frozen } = prepareStaticExportSnapshot(source, { format: 'pptx', includeCut: true });
    const result = await buildPptdPptx(frozen, {
      resolveAsset: async (src) => ({
        bytes: src === FOREGROUND_GIF ? FIRST_CUT_GIF : SECOND_CUT_GIF,
        mimeType: 'image/gif',
      }),
    });
    const parts = unzipSync(result.bytes);
    const images = Object.entries(parts).filter(([name]) => /^ppt\/media\/.*\.gif$/.test(name));
    expect(images).toHaveLength(2);
    expect(images.map(([, bytes]) => Buffer.from(bytes))).toEqual(
      expect.arrayContaining([FIRST_CUT_GIF, SECOND_CUT_GIF]),
    );
    expect(strFromU8(parts['ppt/slides/slide1.xml'])).toContain('<p:pic>');
    expect(strFromU8(parts['ppt/slides/slide2.xml'])).toContain('2 / 2');
    expect(strFromU8(parts['ppt/notesSlides/notesSlide2.xml'])).toContain('Only pinned notes');
    expect(() => assertVideoAsset(FOREGROUND_GIF, FIRST_CUT_GIF)).toThrow(/GIF/);
  });
});
