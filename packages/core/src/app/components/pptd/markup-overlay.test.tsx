import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { MarkupOverlay, markupPath, markupPoint } from './markup-overlay';

it('projects and clips pointer coordinates into a normalized page', () => {
  const rect = { left: 10, top: 20, width: 300, height: 200 };
  expect(markupPoint(rect, 160, 120)).toEqual([0.5, 0.5]);
  expect(markupPoint(rect, 0, 300)).toEqual([0, 1]);
  expect(markupPoint({ ...rect, width: 0 }, 10, 20)).toBeNull();
});

it('renders saved marks and draft distinctly without intercepting normal editor actions', () => {
  const points = [
    [0.1, 0.2],
    [0.9, 0.8],
  ] as const;
  const html = renderToStaticMarkup(
    <MarkupOverlay
      armed={false}
      marks={[
        {
          id: 'm1',
          points,
          strokes: [
            [
              [0, 0],
              [0.3, 0.4],
            ],
          ],
          resolved: true,
        },
      ]}
      selectedId="m1"
      draft={[
        points,
        [
          [0, 0],
          [0.3, 0.4],
        ],
      ]}
      onDraw={() => {}}
    />,
  );
  expect(markupPath(points)).toBe('M0.1 0.2L0.9 0.8');
  expect(html).toContain('pointer-events:none');
  expect(html).toContain('data-markup-id="m1"');
  expect(html).toContain('data-selected="true"');
  expect(html).toContain('data-resolved="true"');
  expect(html).toContain('data-markup-draft="true"');
  expect(html).toContain('M0.1 0.2L0.9 0.8M0 0L0.3 0.4');
});
