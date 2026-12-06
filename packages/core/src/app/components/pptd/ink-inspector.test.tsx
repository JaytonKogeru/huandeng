import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { uiText as t } from '@/lib/huandeng-locale';
import { deckFixture } from '../../../pptd/fixtures.test-utils';
import type { PptdElement } from '../../../pptd/types';
import { PptdInspector } from './inspector';

function render(fields: Partial<PptdElement>) {
  const page = deckFixture([
    { elementId: 'sample', elementType: 'line', bounds: [10, 10, 70, 20], ...fields },
  ]).pages[0];
  const noop = vi.fn();
  return renderToStaticMarkup(
    <PptdInspector
      page={page}
      selectedIds={['sample']}
      theme={{}}
      disabled={false}
      onAlign={noop}
      onBegin={noop}
      onComposition={noop}
      onDistribute={noop}
      onEnd={noop}
      onLayer={noop}
      onPatch={noop}
      onRemove={noop}
      onSelect={noop}
    />,
  );
}

describe('ink selection inspector', () => {
  it('offers actual outline style controls and keeps transform and opacity', () => {
    const html = render({
      inkStroke: true,
      inkOutline: '0,0 70,0 70,20 0,20',
      inkPreset: 'marker',
      opacity: 0.36,
      points: '0,10 70,10',
      border: { color: '#e4b524', width: 18 },
    });
    expect(html).toContain(t('荧光笔'));
    expect(html).toContain(t('画笔颜色'));
    expect(html.match(/data-hd-ink-swatch=/g)).toHaveLength(5);
    expect(html).toMatch(/data-hd-ink-swatch="#e4b524"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/data-hd-ink-swatch="#245bca"[^>]*aria-pressed="false"/);
    expect(html).toContain(t('透明度'));
    expect(html).not.toContain(t('边框线型'));
    expect(html).not.toContain(t('终点箭头'));
  });

  it('retains the ordinary line inspector for lines', () => {
    const html = render({ points: '0,0 70,20' });
    expect(html).toContain(t('终点箭头'));
    expect(html).not.toContain(t('画笔颜色'));
    expect(html).not.toContain('data-hd-ink-swatch');
  });
});
