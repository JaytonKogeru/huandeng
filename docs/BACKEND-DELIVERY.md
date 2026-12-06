# Editor backend delivery contract

The result is a Windows Editor that works from a clean, self-contained package.
The desktop, terminal and Agent plugin use the same project service. Each Project
has at most one live writer and may have independent readers.

## Entrypoints and ownership

| Entry | Where it leads | Boundary to retain |
| --- | --- | --- |
| Windows shortcut, file association and Project tabs | `packages/desktop/main.cjs` and its `service.cjs` child | Reopen and restore tabs. Document writes are separate from renderer and UI settings. A refused writer lock can offer a reader without taking over. |
| `huandeng` CLI | `packages/core/src/pptd/cli.ts` and shared writer | Machine-readable results, offline init/check and old `frame` syntax. Implicit project lookup prefers its writer; an explicit reader URL stays pinned. |
| Agent MCP | `plugins/huandeng/scripts/launch-mcp.mjs` → CLI `mcp` → the same HTTP service | Canonical names, old `huanding` and Story aliases. Reattach between calls after the same Project's writer reopens; never silently switch identity, downgrade to a reader, change an explicit URL or replay a write. |
| Editor capture and export | Revision-bound local renderer and frozen export jobs | Capture visible current controls, Review and History. Old Layout capture maps to Properties. Private capture reads cannot mutate the document; importing a captured image is an explicit operation. |
| Optional local PPTX publisher | `packages/desktop/publisher.cjs` → same saved source, CLI and service → verified atomic copy | Opt-in. Content changes, hidden-page filtering and Notes are independently checked. Local publishing is not cloud sync. |
| Standalone development | Source-only OpenSlide CLI, Vite, demo and site | Preserve development entrypoints; keep them and their dependencies out of Desktop runtime. |

## Acceptance ledger

Green on one row is not release acceptance. For each supported row, attach an
actual receipt, the tested source or package identity, and any separate opt-in
condition. Stop only when every material in-scope gap is closed or specifically
blocked. Use generated files and an isolated profile; never use the existing
Editor installation, account or Projects as regression fixtures.

| Original scope | Passing evidence to attach |
| --- | --- |
| Project data, transaction authority and durability | `store.test.ts`, `static-server.test.ts` and UI document tests: one writer, concurrent explicit readers, stale revisions, reentrant requests, journal/receipt recovery, no partial overwrite, local draft and stable IDs. Native Windows/upgrade: reopen a legacy BOM/CRLF source with comments and opaque fields; preserve unrelated bytes and recover a real overlapping edit/draft. |
| Editor, Story, version history and Presentation | Native Windows/upgrade: Unicode Project, edit/Undo/Redo, restore tabs, cancel safely, named checkpoints/restore, old Story alias, pinned versus live repeat occurrences and separate Notes as rendered in actual PPTX. |
| CLI and Agent connections | Native release: the exact packaged Editor and bundled stdio remain on the same Project across an actual close/reopen. `HUANDENG_MCP_REOPEN=1`: a persistent launcher bridge survives a new writer port, refuses a reader or new identity at the same path, and can save a new explicit operation. Separate protocol tests preserve old aliases, exact Project guidance and human review controls. |
| Visual/full-stack handoff and original assets | Real Editor/Browser: native canvas, keyboard, File preview, one Activity stream shared by Agent, canvas and Activity, live markup and reviewed ink, scoped capture, legacy PSD layer round-trip and recovery. Inspect actual app screenshots when UI is affected. Add service regressions for changed assets independent of page saves. |
| Export and local publisher | Native Windows: PDF, editable PPTX and project ZIP, exact 1920×1080 PNG. With named FFmpeg, inspect actual H.264 stream, dimensions, frame rate and absence of audio; test animated GIF import. `verify-publisher-native.mjs`: two synthetic Projects, separately scoped PPTX output, hidden pages excluded, Notes retained, source unchanged. |
| Packaging and upgrade | From clean source, use `Package-Huandeng.ps1` twice; verify relocated bytes, stable runtime and installer contracts. Run the exact Windows release and upgrade suites. Changes to the software's installed directory, public signing/tag, publishing and deployment have their own later approval. |
| Simpler maintenance, compatible cuts | Read tracked and packaged consumers (including plugin dispatch and dynamic calls) before removing code. Keep only shared production paths; name dev, historical, compat and paused surfaces in the audit rather than counting them as shipped features. Demonstrate unchanged behavior with the matching workflow. |
| Rewrite decision and performance | Trace actual hotspots before replacing a language. Compare build bytes, CLI cold start, complete editing/write and renderer timings as relevant. Prefer small, measured changes; consider a Rust or Go worker only when a bounded hotspot still exceeds the agreed budget after local improvements. |

## Running the lanes

Start with `pnpm check`, core TypeScript, the Vitest unit project,
`pnpm test:native` and `pnpm check:release`. Pass the exact executable to
`scripts/verify-windows-release.mjs` and `scripts/verify-upgrade-workflows.mjs`.
Run `scripts/Test-HuandengInstallation.ps1` only with its synthetic paths.

Produce two different output directories using `Package-Huandeng.ps1`.
`node scripts/verify-replaceable-build.mjs "<build A>" "<build B>"` re-hashes
both outputs. Only the build timestamp can differ. Use the same pinned Electron
runtime, lockfile and tool versions.

Optional real-browser unit fixtures specify their switches at the test. For
`HUANDENG_MCP_REOPEN=1`, use `HUANDENG_MCP_REOPEN_CLI` to bind the plugin
launcher to the packaged CLI. For `HUANDENG_KLECKS_INTEGRATED=1`, point
`HUANDENG_KLECKS_EDITOR_ROOT` to the packaged core's `dist/editor`; the repo
contains the synthetic three-layer fixture. Unit encoder coverage takes
`HUANDENG_FFMPEG`. Keep local checks separate from Android device pairing,
remote sync, pressure and latency, which are paused.

Arbitrary PPTX import, cloud publish, matching fonts across applications,
and arbitrary provider model tasks are outside the supported contract. Keep
tagged historical scripts and evidence out of the installed entrypoint set.
