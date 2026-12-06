import { Toolbar } from '@base-ui/react/toolbar';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MediaInsertMenu } from './media-insert-menu';
import { ScienceInsertMenu } from './science-insert-menu';
import { ShapeInsertMenu } from './shape-insert-menu';

describe('slide insertion organization', () => {
  it('exposes one media trigger instead of separate adjacent image/video triggers', () => {
    const html = renderToStaticMarkup(
      <Toolbar.Root>
        <MediaInsertMenu onImage={() => {}} onVideo={() => {}} />
      </Toolbar.Root>,
    );
    expect(html).toMatch(/Media|\u5a92\u4f53/);
    expect(html).not.toContain('data-hd-import-video');
  });
  it('gives table and formula independent labels, with Data for charts', () => {
    const html = renderToStaticMarkup(
      <Toolbar.Root>
        <ScienceInsertMenu size={[960, 540]} onInsert={() => {}} />
      </Toolbar.Root>,
    );
    expect(html).toMatch(/Formula|\u516c\u5f0f/);
    expect(html).toMatch(/Table|\u8868\u683c/);
    expect(html).toMatch(/Data|\u6570\u636e/);
    expect(html).not.toContain('LaTeX');
  });
  it('keeps shape selection active for a drawing tool', () => {
    const html = renderToStaticMarkup(
      <Toolbar.Root>
        <ShapeInsertMenu disabled={false} active onChoose={() => {}} onInsertIcon={() => {}} />
      </Toolbar.Root>,
    );
    expect(html).toContain('aria-pressed="true"');
  });
});
