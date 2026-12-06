import type { SlideReviewAnnotation } from '../../pptd/types';

export function acknowledgeMarkupDraft(
  drafts: Record<string, SlideReviewAnnotation>,
  pageId: string,
  submitted: SlideReviewAnnotation,
): Record<string, SlideReviewAnnotation> {
  // Saving metadata does not prove a new slide/render scope for newer strokes.
  if (drafts[pageId] !== submitted) return drafts;
  const next = { ...drafts };
  delete next[pageId];
  return next;
}
