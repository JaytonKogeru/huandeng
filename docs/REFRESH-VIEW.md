# Refresh view

The toolbar Refresh view action and Ctrl/Cmd+R reload the Project snapshot and image access without restarting the Editor. Page selection, mounted editing controls, draft content and Undo remain available. Failed requests remain visible and the action can be retried.

## Recovery defect

An image error previously retained a failed URL until the image URL changed or its component was recreated. A snapshot refresh with identical page revisions preserved that failed image. Resource access expires after 15 minutes, while renewal previously ran every 10 minutes; the server returns a cached ticket while it has more than one minute left. The first renewal at 10 minutes therefore did not extend access, leaving a possible 15–20 minute expired interval.

Renewal now schedules the next attempt before the earliest ticket expires. An expiring desktop UI session is renewed through the existing scoped native session bridge. A manual refresh reauthorizes known resources and advances an in-memory image request identity. Image components retry while preserving document identity. This applies to canvas and background images, thumbnails, the asset library and file previews. External URLs and source content revisions are retained. An authorization failure does not advance the refresh identity.

## Verification

- 105 focused unit tests passed: resource expiry, scoped access, asset identity, keyboard behavior, document draft/conflict recovery, Undo and image priorities.
- Two browser regressions passed: transient HTTP failure recovers without losing the draft, scale or page DOM; authorization/permanent-file failure remains visible and retryable.
- Four checks passed in an isolated Windows desktop Project using the candidate executable: visible action, visible failure, Ctrl+R recovery retaining the selected second page and in-progress note, repeated refresh. The inspected recovery screenshot still showed Unsaved · 1 slide.
- Core typecheck, production build and repository Biome check passed.

This is a local development patch on Editor 0.24.0, not a new official release. The existing stable installation remains available for rollback.
