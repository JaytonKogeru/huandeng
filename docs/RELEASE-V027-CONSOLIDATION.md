# HUANDENG 0.27.0 - Consolidation candidate

## Scope and lineage
The official 0.26.0 main tree (4fb0363), advanced Cut Desk line (a08f1dc), and editable-figure line (7d65c1a) are reconciled in a clean isolated integration worktree. The old development and archived refs are retained locally; do not bring private QA archives, stashes, old preview worktrees or user presentations into a public release.

- Restore the source/Cut Desk separation, independent tracks and composed/source-only output; retain the existing track writer and draft/conflict handling.
- Restore one Atelier appearance implementation in the normal package, with Classic/Liquid Glass choice. Retire obsolete root preview copies and cutover scripts from the current source tree (historical commits remain available).
- Restore live native drawing, PSD/painting layers, markup and Agent handoff, private tablet companion, title/video/refresh and integrated Inspector/workspace.
- Keep the official v8 editorial guide, 0.26 desktop-selection/number-wheel/resize/keyboard protections, and existing Base UI toolbar primitives in the advanced Drawing/Media/Shape/Data layout.
- Merge the offline figure entry into the existing Media menu, without a second editor or importer; retain the public Fisher benchmark, not private study-data hooks.

## Initial verification
Frozen dependency install, core typecheck, release and editorial guard, full Biome check (nonblocking pre-existing/style warnings), 176 unit files passed / 9 skipped, 1,697 tests passed / 13 skipped, 28 native contract tests passed. Core production build passed, including staged companion, canonical appearance, and pinned Klecks engine b86ba7d0edb2c48ad21ca58aae4775fccf329632. The restored freehand dependency is already pinned by the old feature line; no new framework was introduced.

## Release gate
This is an integration candidate. Verify the current packaged Windows build, Cut Desk track editing/recovery/output, drawing/PSD round-trips, appearance switching, offline figure integration and existing 0.26 UX on isolated projects. Do not overwrite installed 0.26.0 or resave real track-dependent projects during tests. Do not claim skipped platform-specific tests passed. Publish only an audited source snapshot; preserve original local history.

## Integrated-build acceptance
The packaged development build 63055bb passed the 19-check Windows release harness, 10-check native Cut layer harness and 12-check sequence output harness. The latter inspected actual PNG, PPTX, PDF, MP4 and complete project ZIP, including source-only vs composed output and legacy no-track projects. Evidence under .verification: windows-release-bb2bc64f-85f3-4e70-b80c-7dafe9b32d9b, cut-layers-17a331ba-d427-4a55-bbfb-6d63605eed0f, sequence-output-2c4c2870-8bd0-4650-9fc5-0dfc883d5387.
The first native startup fixture hit an OS-denied project lock port (EACCES); a fresh fixture passed unchanged. Full parallel browser validation reported missing shared Vite optimizer cache files and failures; it has not passed. Do not attribute all failures to the cache without serial verification.
The real appearance test found the resource dropdown lacked the selected state used by the lens. The trigger now exposes aria-pressed and the existing test follows the actual Pages/resource-menu structure, measures lens travel against actual button positions, and verifies Classic persistence and unchanged light theme. Production rebuild and this opt-in real-renderer test passed (1/1).
No installed app or user project was changed. Official publication remains gated on browser and remaining advanced platform/workflow checks.
