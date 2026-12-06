import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  canCopyCanvasHandoff,
  canvasHandoffPrompt,
  directPaintHandoffPrompt,
} from './canvas-handoff';
import { CanvasHandoffSection } from './canvas-handoff-section';

const target = {
  deckId: 'deck-demo',
  pageId: 'stable-page-42',
  pageRevision: 'sha256:page-demo',
  renderRevision: 'sha256:render-demo',
};

describe('Canvas Agent handoff', () => {
  it('only copies a non-empty brief on the exact saved page and revision, until stopped', () => {
    expect(canCopyCanvasHandoff(target, { ...target }, 'Draw a curve', false)).toBe(true);
    expect(canCopyCanvasHandoff(target, { ...target, pageId: 'another' }, 'Draw', false)).toBe(
      false,
    );
    expect(canCopyCanvasHandoff(target, { ...target, deckId: 'other' }, 'Draw', false)).toBe(false);
    expect(canCopyCanvasHandoff(target, { ...target, pageRevision: 'new' }, 'Draw', false)).toBe(
      false,
    );
    expect(canCopyCanvasHandoff(target, { ...target, renderRevision: 'new' }, 'Draw', false)).toBe(
      false,
    );
    expect(canCopyCanvasHandoff(target, undefined, 'Draw', false)).toBe(false);
    expect(canCopyCanvasHandoff(target, target, '  ', false)).toBe(false);
    expect(canCopyCanvasHandoff(target, target, 'Draw', true)).toBe(false);
  });

  it('includes stable scope, native preview workflow, optional pending CLI, and no apply', () => {
    const prompt = canvasHandoffPrompt(target, ' A useful curve ');
    for (const value of Object.values(target)) expect(prompt).toContain(value);
    expect(prompt).toContain('A useful curve');
    expect(prompt).toContain('huandeng_preview');
    expect(prompt).toContain('huandeng propose <transaction.json>');
    expect(prompt).toContain('Stop before applying');
    expect(prompt).toContain('authorized visual surface');
    expect(prompt).not.toMatch(/https?:|x-huandeng-token/);
  });

  it('pins the selected objects and the saved mark, and invalidates a changed reference', () => {
    const scoped = { ...target, referenceElementIds: ['ink-1'], referenceAnnotationId: 'mark-a' };
    expect(canCopyCanvasHandoff(scoped, scoped, 'Finish this sketch', false)).toBe(true);
    expect(
      canCopyCanvasHandoff(
        scoped,
        { ...scoped, referenceElementIds: ['ink-2'] },
        'Finish this sketch',
        false,
      ),
    ).toBe(false);
    expect(
      canCopyCanvasHandoff(
        scoped,
        { ...scoped, referenceAnnotationId: 'mark-b' },
        'Finish this sketch',
        false,
      ),
    ).toBe(false);
    const prompt = canvasHandoffPrompt(scoped, 'Finish this sketch');
    expect(prompt).toContain('"referenceAnnotationId": "mark-a"');
    expect(prompt).toContain('"ink-1"');
    expect(prompt).toContain('huandeng_editor_capture');
  });

  it('renders the editable brief and refresh, copy, and stop controls', () => {
    const html = renderToStaticMarkup(<CanvasHandoffSection scope={target} />);
    expect(html).toContain('stable-page-42');
    expect(html).toMatch(/<textarea[^>]+maxlength="4000"/i);
    expect(html).toContain('Refresh Canvas target');
    expect(html).toContain('Copy Canvas prompt');
    expect(html).toContain('Stop handoff here');
  });
});

it('hands off the exact saved slide for direct visual painting and preserves its editable layers', () => {
  const prompt = directPaintHandoffPrompt(target, 'Paint a sun');
  for (const value of Object.values(target)) expect(prompt).toContain(value);
  expect(prompt).toContain('Open painting workspace');
  expect(prompt).toContain('Save to slide');
  expect(prompt).toContain('Stop if the slide or either revision differs');
  expect(prompt).not.toMatch(/propos|approv|https?:/i);
  const html = renderToStaticMarkup(<CanvasHandoffSection scope={target} onOpenPaint={() => {}} />);
  expect(html).toContain('Copy direct painting brief');
  expect(html).toContain('Open painting workspace');
});
