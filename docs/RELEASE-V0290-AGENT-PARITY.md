# HUANDENG v0.29.0 — programmable Editor

Date: 2026-12-07 (Australia/Sydney).

## Result

The Editor now exposes typed operations for saved documents, live workspace controls, native Desktop behavior, Paint and media. Agent commands use the existing application services and protected writer paths. Natural-language conversation remains outside this surface.

The implementation is discoverable through `huandeng_capabilities`. Its `coverage` domain links semantic actions to actual UI source anchors, command/schema entry points, requirements and executable checks. Source-linked inventory tests detect missing commands, missing anchors and invalid check references.

| Area | Implemented surface |
| --- | --- |
| Saved documents | Schemas for all 21 writer operations: objects, pages, notes, Project metadata/composition, Cut, timelines and existing authoring operations |
| Prepared authoring | 15 actions using the same UI helpers: grouping, copy/move/duplicate, transforms, align/distribute/order, text and table operations |
| Live workspace | Selection by stable identity, six workspace views, Pages/Cut, dock tabs and sizing, zoom/scroll, file preview, refresh, dialogs and preferences |
| Desktop | Explicit Project create/open, activation and ordering, window geometry, appearance, file reveal and guarded closure |
| Clipboard/history | Actual rich copy/cut/paste, document save and shared Undo/Redo |
| Paint | 37 operation families, all seven native brushes and all sixteen embedded filters; layers, selections, text, imports, editable PSD, export, history and save |
| Presentation/media | Actual presentation controls and registered video preview/presentation players, including seek and runtime playback settings |
| Project services | Redo, project checkpoints, integrity diagnostics, bounded file preview, recovery, Cut reads, original image import, local Figure recognition and MP4-to-GIF conversion |

The 28 authoring and 40 Desktop inventory entries overlap where several UI controls use a shared service. They are implementation mappings, not a percentage of all possible interaction combinations.

## Shared execution and observability

Writer actions retain revision checks, preview hashes, durable receipts and the operation journal. The prepared-action planner is read-only and returns the exact transaction to apply.

Live commands require explicit Project, writer epoch, renderer and request identities. The broker delivers each command at most once, validates UI ownership for registration/delivery/acknowledgement, bounds its resource usage and preserves receipt identities during the writer epoch. A lost delivery acknowledgement is reported as indeterminate and is not silently retried as a new mutation.

UI acknowledgements wait for a real React commit. Writer persistence and renderer observation are separate states: dependent live commands can observe the new page revision and bind their `expected` preconditions. The state also exposes readiness, loading, draft blockers and UI errors.

Paint uses the actual pinned Klecks engine. Saving still traverses the normal Editor callback, writer receipt, external-commit history and iframe acknowledgement. The direct raster save endpoint remains UI-only.

Closing another Project returns its real guarded outcome. Closing the calling Project or window first acknowledges acceptance, then performs the guarded close; completion is observed separately. Existing draft, Live Drawing, Paint, producer and writer-lock protections remain active.

## Defects resolved during implementation

- Invalid replacement renderer registration previously invalidated admitted work before validating the new state. Registration and heartbeat updates now validate before mutation.
- Collection PDF/PPTX exports silently ignored page/occurrence/version restrictions. Unsupported restrictions now fail explicitly.
- Exact PNG output could disagree with its page alias, occurrence or pinned version, and repeated pages could choose the first appearance. Shared target resolution now rejects contradictions and ambiguity and accepts valid aliases.
- Invalid HTTP target types could be dropped, turning an intended exact render into a default target. They now fail before rendering.
- MCP/CLI lacked the existing hidden-page Cut composition option. They now forward it explicitly.
- The project-action JSON file cap excluded the upper part of its advertised image-import range. Its file budget now matches that envelope while editor commands retain their separate bound.
- Closing another newly created Project could return an acceptance receipt even when its loading guard rejected closure. The actual rejection now reaches the caller, and readiness is observable.
- The first packaged candidate omitted the new native-control module from the Desktop file whitelist, so its Electron entry could not start even though the Core CLI check passed. The whitelist is corrected, and the existing package verifier now checks the recursive static local module graph before deployment. The actual unmodified bad package is retained as a negative test and is rejected with the exact missing dependency.

The native acceptance work also distinguished caller mistakes and environment state from product defects: project checkpoints use render revisions, and a dependent UI selection must observe the writer's committed revision. A native event trace showed that a test host had been minimized about 96 seconds before New Project, leaving its content area at zero size; the event's origin was not established. The release harness now restores only its own test host before returning from background exports to GUI interaction, retaining the original canvas assertions. The public Desktop restore command independently observes actual visibility, minimization and content size before reporting success, and the Agent acceptance exercises minimize/restore followed by guide creation. Failed runs and event traces remain available; the New Project business flow does not force window activation.

## Verification

The source acceptance gates passed on 2026-12-07 (Australia/Sydney). Counts below describe executed checks, not a percentage of all possible behavior.

| Gate | Observed result |
| --- | --- |
| Full unit regression | 1,896 passed, 15 skipped by the existing configuration; 200 passed test files and 9 skipped files; zero failures |
| Browser reliability, including actual React commit acknowledgement | 26 passed |
| Native contracts, including packaged local dependencies | 47 passed |
| Built stdio MCP discovery, binding and forced writer restart | 26 passed, 1 skipped |
| Pinned Paint engine | 36 checks passed; all 37 operation families exercised; zero page errors |
| Source Electron through public MCP/CLI | 14 end-to-end checks passed, including observed minimize/restore and guide creation; zero page errors |
| Core typecheck and production build | Passed |

The native acceptance verifies actual clipboard contents, saved object identity, stale-state rejection, exact request replay, live workspace state, Cut and named versions, real media properties and guarded Project/window closure. Paint verification compares exported PNG/PSD hashes with the saved files and source-artifact revisions, checks the exact object removed/restored by Undo/Redo, and compares decoded pixels after reopening the PSD.

Source evidence is retained under `.verification/`: `v0290-unit-release.json`, `v0290-browser-reliability.log`, `v0290-native-contracts-release.log`, `v0290-stdio-mcp-restart.log`, `v0290-paint-built-engine.json`, and `agent-parity-5e1eb68e-0a69-4698-9a28-d3680fad4b2c/report.json`. The source probe records its dirty-worktree fingerprint separately from the base commit. Failed probes and the negative export regression remain available for diagnosis. `v0290-desktop-package-regression.log` records rejection of the actual incomplete package; the dependency/whitelist suite passed all 8 cases, including 3 new regressions (`v0290-desktop-package-tests.log`).

An earlier full regression run encountered Windows `EBUSY` while creating a junction fixture, before its product assertion (`v0290-unit-final.json`). The unchanged guidance test then passed all 7 cases in isolation, and the complete unchanged suite passed on the release rerun. Both outcomes are retained.

Package acceptance also recorded a post-restart screenshot timeout and two new-guide visibility timeouts. The isolated restart probe, a native-event diagnostic run and a copy that only captures state after failure passed without changing the product code or assertions. Their origin remains unresolved; a passing rerun does not establish a cause. Release, upgrade and Agent acceptance now retain bounded, read-only native-window and renderer geometry snapshots after failure, so future occurrences carry the missing evidence. The original failed reports remain under `.verification/upgrade-workflows-dc9e061e-8a92-41d3-bbf2-07de92878a08`, `agent-parity-06c62371-0459-44df-a82e-479ddc42f4aa` and `agent-parity-c0e4845f-fef6-4495-b282-3abb39bf8a22`.

The committed CI gates in `.github/workflows/ci.yml` repeat the source checks and run Windows release, upgrade and Agent acceptance against the packaged application. Package reports record the package's actual source identity; source-run results alone do not certify a package.

## Context and compatibility

Root instructions remain within their existing byte budget and link to the on-demand operation guide. Schemas and source-linked inventories are loaded by domain. The expanded context inventory includes the mixed code/prose modules, their exact byte sizes and hashes; file-level classification is distinct from full semantic review.

Existing research evidence, hypotheses, decision history and negative context-evaluation records are preserved. This release adds functional validation; it does not turn prior scientific conclusions or the earlier context pilot into mandatory assumptions.

Projects retain the PPTD format and normal save/history behavior. Human proposal approval, device pairing and OS permission grants retain their existing authority boundaries. Native and live media/Paint actions require their actual host. Automated checks establish the tested functional properties; visual judgment and scientific validity still require their own evidence.

Usage and executable verification entry points: [Agent operations](AGENT-FUNCTIONAL-PARITY.md).
