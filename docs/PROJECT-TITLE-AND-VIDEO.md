# Project title and local video

## Audit

The editor already plays click builds (`appear`, `fade-in`, `fade-out`, `disappear`,
`pulse`, `move`) and version 1 property timelines. The only slide transition is
fade. Static exports use the base layout. The MP4 export pipeline captures native
page animation without audio or slide transitions and limits a job to 10 minutes
or 18,000 frames. Animated GIF/APNG/WebP inputs are rejected by that pipeline.

Before this change, a manifest could contain `title`, but no shared transaction
could change it. `project.replace` edits the Story/Sections/Presentations model,
not the manifest title. The renderer had no video object, although the asset
server already knew the MP4 MIME type.

## Contract

`project.title.set` accepts a non-empty, single-line `title` up to 240 characters
and requires `expected.manifest`. It preserves the remaining manifest source and
uses the same preview, apply, history and Undo as other document operations.
The title bar and `project-title` CLI expose that transaction. Changing a title
does not move the project folder or rename a Presentation.

`video` is a native object with a project-relative `src`, a required
`poster: {src, sourceName?}`, ordinary bounds/fit, and optional
`playback: {muted?: boolean, loop?: boolean}`. Defaults are muted, no loop and no
autoplay. Local H.264 MP4 files up to 64 MiB are imported without transcoding.
The editor captures a real frame for the poster and verifies browser decoding;
CLI/MCP imports provide an explicit PNG/JPEG poster. The shared writer validates
the container and persists original bytes by content hash. Both source and poster
remain portable with project ZIPs and participate in render revisions.

The edit canvas stays on its poster while the selected video can be previewed in
a real player. Live presentation offers native play/pause, seek and volume
controls. Player interaction must not advance slides or trigger build shortcuts.
Changing slides, closing preview, or blacking out pauses media. Video is not a
new animation clock and is not automatically synchronized to page builds.

PNG/PDF/PPTX and the existing page-animation MP4 exporter use the poster. Their
reports explicitly identify `VIDEO_POSTER_ONLY`; PPTX contains an editable image,
not an embedded movie or a fake play link. Original video remains in PPTD/ZIP.

## Validation plan

- Title transaction: preview leaves bytes intact, CAS rejects stale/missing
  manifest revisions, unrelated source survives, Undo restores the title.
- Video: reject malformed/truncated/unsupported containers and invalid posters;
  preserve/deduplicate originals; validate the object schema and both references.
- Asset responses: test byte ranges, suffix/open ranges, invalid requests, ETag
  behavior and content revision enforcement.
- Browser and native Editor: import an actual short H.264 fixture, inspect poster,
  play/pause/seek, preserve slide position during controls, pause on navigation;
  verify title UI and CLI through the same writer.
- Export: render a poster in PNG/PDF/PPTX, confirm the warning and portable ZIP
  contains both original assets. Run focused tests, typecheck, Biome and build.

## Relocation

Writer leases and discovery are bound to the canonical project root/entry. Move a
project only after the desktop's ordinary close flow has saved or retained drafts
and released the writer. Then move the complete folder, open its new `deck.pptd`,
and rebind author clients to the new entry. The current user project remains open
and unchanged during feature development; relocation is coordinated separately.

## Source verification, 2026-11-14

The resumed feature passed all 94 focused unit tests across title transactions,
video import, byte ranges, image import, asset delivery and exports. Its real
browser test decoded the fixture, played, paused and sought the movie, preserved
slide interaction boundaries, captured a real poster and paused inactive media.
Core typechecking, repository Biome and the production build completed with exit
code zero. Native packaged acceptance is recorded separately after packaging.
The running author's Editor and its open Projects were not closed or modified
by these source checks.

The MCP render download also now reuses the selected Project capability, validates
the returned download origin and route, and refuses redirects. Its 18 MCP tests
passed, including authenticated image delivery and rejection of foreign origins,
other local ports, credential-bearing URLs and non-export routes. Server-side
resource authorization remains unchanged.
