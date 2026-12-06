import type { CutSheet } from './cut-sheet';
import { hashBytes } from './persistence';
import type { DeckSnapshot } from './types';

export const FOREGROUND_GIF = 'media/cut-mark.gif';
export const REPEATED_GIF = 'assets/repeated-cut-mark.gif';

const twoFrameGif = (firstColor: string, secondColor: string) =>
  Buffer.from(
    [
      '474946383961 01000100 800000',
      firstColor,
      secondColor,
      '21ff0b 4e45545343415045322e30 0301000000',
      '21f9040032000000 2c000000000100010000 0202440100',
      '21f9040032000000 2c000000000100010000 02024c0100',
      '3b',
    ]
      .join('')
      .replaceAll(' ', ''),
    'hex',
  );

export const FIRST_CUT_GIF = twoFrameGif('e6282e', 'ff9b31');
export const SECOND_CUT_GIF = twoFrameGif('18a345', '2466d1');

export function cutExportSheet(
  snapshot: DeckSnapshot,
  sequenceId: string | null = snapshot.presentationId ?? null,
  repeated?: string,
): CutSheet {
  return {
    schemaVersion: 1,
    sequenceId,
    groups: [
      {
        id: 'test-foreground',
        title: 'Shared foreground',
        scope: { kind: 'all' },
        layers: [
          {
            id: 'mark',
            element: {
              elementId: 'mark',
              elementType: 'image',
              src: FOREGROUND_GIF,
              bounds: [0.5, 0.35, 0.25, 0.25],
              fit: { mode: 'fill' },
            },
          },
          {
            id: 'position',
            element: {
              elementId: 'position',
              elementType: 'text',
              bounds: [0.12, 0.65, 0.32, 0.14],
              content: { fontSize: 32, color: '#162237' },
            },
            binding: 'fraction',
          },
        ],
        ...(repeated
          ? {
              overrides: [
                {
                  occurrenceId: repeated,
                  layers: {
                    mark: { properties: { src: REPEATED_GIF } },
                  },
                },
              ],
            }
          : {}),
      },
    ],
  };
}

export function cutExportFingerprints(snapshot: DeckSnapshot) {
  snapshot.cutAssetRevisions = {
    [FOREGROUND_GIF]: hashBytes(FIRST_CUT_GIF),
    [REPEATED_GIF]: hashBytes(SECOND_CUT_GIF),
  };
  return snapshot;
}
