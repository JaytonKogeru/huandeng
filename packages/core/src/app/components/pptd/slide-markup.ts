import { annotationPaths } from '../../../pptd/annotation-paths';
import type { SlideReviewAnnotation } from '../../../pptd/types';
import type { CanvasHandoffScope } from './canvas-handoff';

export function markIsCurrent(
  mark: Pick<SlideReviewAnnotation, 'pageRevision' | 'renderRevision'>,
  scope: CanvasHandoffScope,
) {
  return mark.pageRevision === scope.pageRevision && mark.renderRevision === scope.renderRevision;
}

export function selectPaintMarkup(
  annotations: readonly SlideReviewAnnotation[],
  scope: CanvasHandoffScope,
  selectedId: string,
) {
  const marks = annotations.filter((mark) => !mark.resolved && markIsCurrent(mark, scope));
  const selected = marks.find((mark) => mark.id === selectedId);
  return selected ? { selected, marks: [selected] } : undefined;
}

export function markupHandoff(mark: SlideReviewAnnotation, scope: CanvasHandoffScope): string {
  if (!markIsCurrent(mark, scope) || mark.resolved)
    throw new Error('Select a current unresolved markup from this slide.');
  const normalized = annotationPaths(mark).map((path) =>
    path.map(([x, y]) => [Number(x.toFixed(4)), Number(y.toFixed(4))]),
  );
  return [
    'HUANDENG | Follow a drawn markup on this slide',
    'Use only the Editor and changes already authorized by the user.',
    JSON.stringify(
      {
        ...scope,
        markupId: mark.id,
        elementId: mark.elementId,
        normalizedPoints: normalized[0],
        normalizedPaths: normalized,
      },
      null,
      2,
    ),
    'Instruction attached to the drawn area:',
    mark.note.trim() ||
      'No text was attached. Use the visible sketch as visual context and follow the existing user brief.',
    'Use huandeng_editor_capture with markup:true and the exact deckId, pageId, pageRevision and renderRevision above to see only this slide and its current marks. Or open the same slide in the authorized Editor.',
    'Inspect the original slide and the visible Markup layer. Points are normalized (0,0 upper left; 1,1 lower right). Keep separate paths separate; they form one drawn instruction. Follow the marked areas or the explicitly bound editable object. If its page or render revision differs, verify the location instead of guessing.',
    'Apply only the authorized change on the original slide through the existing Editor or authoring tools; preserve other objects and keep the result editable. Report what you actually changed. Marks are separate from artwork and export.',
  ].join('\n');
}
