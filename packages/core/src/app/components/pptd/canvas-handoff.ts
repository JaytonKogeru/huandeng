export type CanvasHandoffScope = {
  deckId: string;
  pageId: string;
  pageRevision: string;
  renderRevision: string;
  pageLabel?: string;
  referenceElementIds?: string[];
  referenceAnnotationId?: string;
};

export function sameCanvasHandoffScope(a?: CanvasHandoffScope, b?: CanvasHandoffScope): boolean {
  return (
    !!a &&
    !!b &&
    a.deckId === b.deckId &&
    a.pageId === b.pageId &&
    a.pageRevision === b.pageRevision &&
    a.renderRevision === b.renderRevision
  );
}

export function canCopyCanvasHandoff(
  target: CanvasHandoffScope | undefined,
  scope: CanvasHandoffScope | undefined,
  brief: string,
  stopped: boolean,
): boolean {
  return (
    !stopped &&
    !!brief.trim() &&
    sameCanvasHandoffScope(target, scope) &&
    JSON.stringify(target?.referenceElementIds ?? []) ===
      JSON.stringify(scope?.referenceElementIds ?? []) &&
    target?.referenceAnnotationId === scope?.referenceAnnotationId
  );
}

export function canvasHandoffPrompt(scope: CanvasHandoffScope, brief: string): string {
  return [
    'HUANDENG Canvas | preview-only handoff',
    'Use the existing connected HUANDENG tools. This prompt does not grant file, desktop, or write access.',
    JSON.stringify(scope, null, 2),
    'User drawing brief:',
    brief.trim(),
    '',
    'Use huandeng_context and huandeng_page_read to read the target by deck and page ID. Check both revisions; if either differs, stop and report that the brief needs refreshing. Do not silently target another page or rebase.',
    'Use only an authorized visual surface if available: inspect a rendered preview, or use a confirmed disposable demo copy. Never use mouse control, file writes or huandeng_apply to change the original project for this handoff.',
    ...(scope.referenceAnnotationId
      ? [
          'referenceAnnotationId identifies the saved sketch to follow. Read its note and normalized geometry from the saved page. If available, call huandeng_editor_capture with markup:true and the exact saved pageId, pageRevision and renderRevision to see it in context. The marks are directions and are not presentation artwork.',
        ]
      : []),
    'Read referenceElementIds as the selected visual references, not permission to modify them. For drawing or continuation, add new native editable line/shape elements on this page rather than replacing selected strokes, other objects, or notes. Give added freehand lines inkStroke: true and inkAuthor: "agent"; group multiple related additions into a separate named native group when useful. For an explicitly requested object revision, limit the operation to those objects.',
    'Run huandeng_preview on the original without saving. Return focused editable operations and the preview for review, including what stays unchanged and how to undo after a human-approved apply. Stop before applying.',
    'If the existing HUANDENG CLI is already authorized and connected to this workstation, submit the reviewed preview as a pending item with huandeng propose <transaction.json> --title <title> (use the already-configured bundled CLI invocation if huandeng is not on PATH). Use a temporary file outside the source tree and do not include secrets. This only submits for human review in Activity; it does not apply. With MCP only, return the preview and wait.',
    'If no visual surface is available, label the proposal structural only. Do not claim that you saw or drew on the canvas.',
  ].join('\n');
}

export function directPaintHandoffPrompt(scope: CanvasHandoffScope, brief: string): string {
  return [
    'HUANDENG | Continue the layered painting on this slide',
    'Use the already-open Editor with visual access that the user has authorized.',
    JSON.stringify(scope, null, 2),
    'Drawing brief:',
    brief.trim(),
    '',
    'Confirm the active project, exact slide ID, and both saved revisions. Stop if the slide or either revision differs.',
    'In Agent Setup > Canvas Agent handoff, select Open painting workspace for the same target.',
    'Inspect the existing art and slide reference, then use the real brush and layer controls to draw on that slide. Keep native slide objects and other layers intact except as requested.',
    'Use Save to slide when finished. Leave the painting open for the next turn or choose Edit objects to select the editable objects on this same slide. Report the change you actually saved.',
    'If the authorized Editor surface is unavailable, report that you did not draw; do not substitute a flattened image or a different slide.',
  ].join('\n');
}
