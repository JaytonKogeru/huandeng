# HUANDENG Editor v0.28.1 — audit reliability repair

## Purpose and scope

This patch turns demonstrated audit failures into executable regression checks. The work starts from `editor-v0.28.0` (source `3d679cc99db797d9043fc62b07f0f690b6e9f874`; equivalent main tree `2e8967209d2ad0504e98263f435c322a73aa80d7`). Product version is 0.28.1; the internal core package version is independent.

AGY supplies independent audit evidence. ChatGPT implements through direct file, command, browser-test and packaging operations. No local model session is required for this work.

The initial evidence includes the v0.27 Markdown audit, the v0.28 independent Codex report beginning at line 12780 of the archived output, AGY audit transcripts, and Windows release/upgrade-workflow screenshots. Not every historical transcript was recovered in full. Source inspection and new regression tests determine which findings this patch treats as demonstrated defects; agreement between auditors alone is not the acceptance criterion.

## User-visible repairs

### Drawing, annotations and save ownership

- A Paint save has a stable request identity, original target, exact PNG/PSD payload and matching acknowledgment. A delayed acknowledgment cannot mark newer strokes as saved.
- An ambiguous request retains its exact retry payload. A known first-attempt rejection releases that attempt; a later rejection after an earlier ambiguous request does not erase the earlier uncertainty.
- Downloading a PSD snapshots the current drawing, independently of a retained earlier save request. Import and close cannot silently abandon an unresolved save.
- Paint retains its original rendering source if an external edit removes its Presentation or Main Slide. Project organization cannot mutate the active Paint scope. A stale save remains a conflict rather than being redirected.
- Paint can start on an empty slide without manufacturing a raster artifact first. Locale/theme updates no longer recreate the drawing session.
- Markup saving clears only the exact submitted draft object. Text or strokes added while the save is pending survive, at their original page/render scope. Metadata acknowledgments do not rebase strokes onto an unrelated newer slide.
- Live Drawing preserves nonempty ink after revision conflict or write failure. Concurrent finish calls share one commit; an ambiguous retry reuses the prepared transaction even if canvas size changes. Durable completion enters the same Undo history as other edits.
- The UI retains nonempty or conflicted live drawing state and offers a scoped JSON download before explicit discard.

### Project, history and desktop lifecycle

- Closing a workspace freezes all renderers before flushing any of them, revalidates after persistence, and resumes every renderer if one tab vetoes closing.
- Native Edit commands target the actually focused window, including the New Project dialog. Its Undo/Select All operations cannot modify a background editor.
- Writer-lock conflicts use the same interactive read-only recovery across Open, Recent and other entry points.
- Project creation stages its own files and publishes the manifest last; an interrupted attempt removes only its own partial files and preserves existing directories.
- All saved workspace tabs are restored. Updating save status preserves the focused close button.
- Checkpoint listing isolates malformed entries and reports diagnostics while continuing to expose healthy versions. Corrupt restoration still fails explicitly.
- Project checkpoints reject auxiliary drafts, composition and Paint launch/save scope instead of reporting a checkpoint that excludes them.
- Notes/history composition callbacks retain their original owner and release on blur, unmount and read-only transitions. Inspector tabs remain accessible in narrow windows.
- Proposal acceptance preserves its nonce through persistence errors and reconciles durable commit receipts after reopening. Inbox updates use named events on the existing project stream.

### Cut, resources and export

- Cut span endpoints can be staged before the first property change creates a track. Empty legacy spans are accepted on read and removed by validated rewrites.
- Controls remain mounted during save/refresh. Queued keyboard edits use the latest acknowledged state, and Ctrl+S saves or retries the active Cut draft.
- Escape, pointer cancellation, lost capture, blur and unmount roll back transient geometry previews.
- Large Cut sheets render bounded visible track cells while retaining stable row headers and keyboard focus. Missing Presentation targets expose draft Copy/Discard recovery.
- Project resource authorization caches have bounded tickets, expiration handling, exact pinned revision scope and generation-based teardown. Late work from a closed project cannot repopulate the next project's cache.
- Each MP4 export keeps a unique full suffix even for repeated pinned occurrences and long Unicode project names.
- Deleting a Presentation removes its owned Cut sheet in the same undoable operation. Legacy orphan records remain preserved; unreachable orphan assets do not block Project ZIP export.
- Whole Project ZIP export is available without a selected output sequence.
- Offline figure recognition retains the original upload during cancellation or recognition failure, so the original can still be inserted.
- Tablet polling cannot overwrite a newly created invitation. The entry point is shown only when the writer advertises the companion capability.

### Agent connection

- MCP stdio initialization no longer depends on an already open, uniquely selected Project. Zero/multiple projects and invalid targets are recoverable tool states.
- Project discovery/selection is explicit. Proposal submission/reading and live drawing draft inspection are capability-gated.
- Foreground selection is scoped to UI credential, renderer and monotonic sequence, with an expiring lease. Competing foreground editors report ambiguity instead of choosing a slide arbitrarily.
- Writer capabilities are explicit and compatible with older discoveries that omit the optional field.

## Executable acceptance

The regression suite includes deliberate delayed replies, lost durable replies, corrupt files, failed renames, competing selections, obsolete targets, focus changes, pointer cancellation and large Cut sheets.

The following gates are the release acceptance paths:

| Gate | What it establishes |
| --- | --- |
| `pnpm test` | Unit and local integration contracts, including write/retry/history invariants |
| `pnpm test:reliability` | Real Chromium interactions for Cut, Notes, Markup, Tablet, Paint and Project ZIP |
| `pnpm test:native` | Electron shell, project lifecycle, plugin discovery and packaging source contracts |
| `HUANDENG_MCP_REOPEN=1` with `static-server.test.ts` after a core build | Real spawned stdio transport, explicit selection and writer reopen |
| `pnpm typecheck`, `pnpm check`, `pnpm check:release` | Type, formatting, editorial and product version consistency |
| `pnpm check:context` | Exact context inventory and executable contract references |
| `verify-windows-release.mjs <exe>` | Packaged runtime identity, offline assets, project writing and export smoke checks |
| `verify-upgrade-workflows.mjs <exe>` | Isolated native workflows, including focused dialog editing, multi-renderer closing, compact Inspector and Paint scope retention |

Test counts from overlapping focused runs must not be summed as distinct coverage. Final command logs and native screenshots are recorded under the ignored `.verification` evidence directory. Test scripts create isolated profiles and disposable Projects; they do not use the author's existing Project as a fixture.

Packaging fingerprints the actual tracked and eligible untracked source bytes at its boundaries, not only HEAD and porcelain status. Official packages require a clean checkout and matching product tag. Their build identity includes source revision, content digest, pinned runtime and payload hashes. Publishing and installation must use the tested package identity.

## Context management becomes part of the project

See [CONTEXT-MANAGEMENT.md](CONTEXT-MANAGEMENT.md), [engineering-contracts.json](engineering-contracts.json), and the generated [agent-context-inventory.json](agent-context-inventory.json).

Root instructions are a short entry point. Existing scientific evidence, methodological rationale, negative results, decision history and provisional hypotheses stay accessible on demand. The original root guide remains available in the v0.28.0 Git record.

The inventory records paths, exact bytes and hashes across documentation and structured context records. Automatically inferred categories are provisional search hints, not semantic proof of redundancy and not authorization to delete evidence. This release does not claim a complete manual classification of every paragraph.

The A/B/C pilot is **not run**. The preregistered design specifies two tasks, three independent replicates per condition per task, equal budgets, blinded judging and a retention threshold. Before any worker run, exact fixtures, allowed context, isolation, scoring anchors and worker/judge configuration must be frozen and hashed. Bundle comparisons cannot justify causal claims about individual instructions. No benchmark scores or context-quality conclusions are reported in this release.

## Remaining limits and follow-up

- Native recovery checks confirmed that a removed Paint target keeps its private canvas and PSD backup. The surrounding navigation header can already follow another remaining slide while that private canvas is retained; a changed-target save is rejected. Returning from Paint makes the navigation and visible canvas agree again. A clearer retained-target label is a follow-up UI refinement.
- Host Paint labels follow the selected application locale; some upstream Klecks controls still follow the operating-system locale.
- Unfinished Live Drawing is retained in the writer process, not in a new crash-recovery journal. Completed transactions retain the existing durable journal guarantees.
- Physical IME/device behavior and perceived rendering smoothness require appropriate native/hardware observation. Synthetic composition and browser tests do not establish universal hardware compatibility.
- Glass rendering cost and broad canvas batching concerns remain unmeasured. They are profiling questions, not established causes and not required assumptions.
- Larger route/component consolidation should follow these stable contracts. Extract shared lifecycle/scope logic only where real callers need it; avoid broad migration during a data-reliability patch.
- A scientific or context-management evaluation must preserve contradictory and negative results. Its outcome concerns the tested context treatment and task budget, not proof or disproof of a scientific hypothesis.
