# HUANDENG Editor v0.28.2 — independent audit and reliability repair

## Scope and provenance

This release follows the AGY v0.27.0, v0.28.0 and v0.28.1 audits with independent source inspection, fault injection, browser interactions and native Windows acceptance. The audited v0.28.1 worktree was `7174416983932f21545ea978eae8e2a9a6965c10`. The release branch starts from `origin/main` at `305eb0da0988fabf3762f562f793d0f1a9b983dd`; their trees were verified identical before carrying these changes forward. The previously installed package was `HUANDENG-v0.28.1-2eb7a80`.

The AGY v0.28.1 Codex report (`task-165`, `output.txt`, final report at lines 12919–12999) is retained in the author's local audit archive. Prior release notes and contradictory findings remain in Git. An earlier release note saying a path was fixed is historical evidence, not a substitute for the new counterexample.

Implementation used direct tools and independent review agents. No new local Codex, Claude or Antigravity model session was launched. The separate worktree is `D:\_Proj\Huandeng-v0282-20261207`, branch `release/v0282-audit-reliability`.

## Demonstrated failures and resulting behavior

| Area | Reproduced or inspected failure | Repair and executable evidence |
| --- | --- | --- |
| Retained Live Drawing | Ordinary tab/window close could stop the writer with nonempty or conflicted ink. | The writer provides an authenticated close lease. New drawing writes freeze, pending finish drains, and retained strokes veto closure. Renderer dirty state includes ink. `live-drawing.test.ts`, `close-barrier.test.ts`, authenticated HTTP tests and native tab/window tests cover it. |
| Failed Live Drawing finish | A failed finish could leave the session permanently `finishing`. | An unresolved finish keeps the exact prepared transaction and strokes. The editor can retry its receipt or explicitly discard. Recovered durable completion enters Undo once. |
| Final close acknowledgement | A previously acknowledged renderer could become dirty while another renderer was still being checked. | All renderers seal, then the main process synchronously validates current draft generations and writer leases immediately before starting disposal. A late Notes callback invalidates the earlier seal and preserves its text. |
| Async producer delivery | A promise could finish before React committed its newly delivered draft. Clipboard/Cut work could start before the close guard admitted it. | Producer counters are synchronous; a generation latch lasts until a committed layout effect acknowledges delivery. Copy/Cut starts inside the guard. Paint stays guarded through durable receipt reconciliation and refresh. `pptd-close-tasks.test.ts` covers stale-render acknowledgement. |
| Paint lost reply | A retry after deleting the original slide or evicting the eight-entry cache could fail before looking up a completed save. | Durable receipt lookup precedes live target/revision checks. Request identity, original scope and PNG/PSD hashes are validated. Tests cover nine intervening saves, target removal, writer restart and a new renderer identity; retries preserve the original operation and changed payloads are rejected. |
| Resource tickets | A missing unversioned image produced a successful response without a ticket, causing render invalidation and immediate repeated requests. | Missing resources receive bounded backoff (5–60 seconds); no render invalidation occurs without a usable ticket. Explicit refresh permits repair. Healthy resources in the same batch continue. |
| Normalized resource revisions | Independently found: the writer can return a content revision for an unversioned image, but the client still looked up its unresolved default key. | The returned revision becomes the default only if the selected default has not changed in the meantime. One real resource resolves without a repeat loop; newer pinned selections remain intact. |
| Proposal Inbox | One receipt lookup exception could leave `applying` stuck or reject loading the entire inbox. A failed initial load could remain memoized forever. | Reconciliation isolates each record, retains errors as recoverable state and retries unresolved receipts on reopen. A failed load clears its rejected promise and partial state. Healthy proposals remain available. |
| New Project rollback | Recursive cleanup after a failed initialization could erase foreign files created concurrently in the target directory. | Files publish exclusively, manifest last. Rollback removes only unchanged entries created by this attempt and empty owned directories. Tests retain foreign root/nested files, competing destinations and subsequent author edits. |
| MCP discovery and binding | A rejected old binding could clear a newer binding; stale authentication could block finding a fresh writer. | Binding cleanup checks promise identity. Discovery proceeds across stale identities while transient network, timeout and server errors can retry within a fixed deadline. A regression caught and corrected accidental suppression of same-writer transient retries. |
| Selection leases | Expiry removed the sequence watermark, allowing an old foreground selection to return. | Sequence watermarks survive lease expiry in a bounded map. Stale sequence updates remain rejected. |
| Cut span staging | Staged start/end positions survived a successful save and could recreate an undone span. | Successful acknowledgement clears staged endpoints. Scope includes presentation/metadata identity. Browser tests save, undo and apply a new property, checking the new span's actual occurrence. |
| Tablet polling | Requests slower than the polling interval continually superseded one another. | One polling request is in flight at a time; stale responses still cannot overwrite a newly created invitation. A controlled slow-response test advances several poll intervals. |
| Desktop entry points | New/Open shortcuts could escape presentation mode; cold-start restoration bypassed writer-lock recovery. | Presentation mode blocks those navigation commands. Cold-start uses the same interactive recovery path as Open/Recent. |
| Routine interface | Inspector tabs wrapped, checkpoint notices covered controls, workbench actions separated, Markup Escape failed inside notes, and selection listeners re-bound on every keystroke. | Compact Inspector layout, lower checkpoint notice, grouped workbench actions, textarea Escape handling that respects composition, stable listener lifetime, activity reporting and scrollbar-corner styling. Browser and native checks exercise the affected interactions. |

Tests retain the original counterexamples. Requirements that the software can enforce belong in the implementation or an executable contract, rather than additional instructions telling an agent to remember the same failure.

## Verification record

The complete unit run on the repaired source passed **1,793 tests**, with **zero failures and 15 existing conditional skips**, across 196 test files. These skips include platform-dependent behavior and opt-in local/native scenarios. The post-build `HUANDENG_MCP_REOPEN=1` HTTP/stdio suite separately passed **26 tests**, with its unrelated optional Canvas case skipped; this exercises zero/multiple-project initialization and writer reopen. These counts overlap and must not be summed as unique coverage.

Four Chromium reliability suites exercise 24 distinct cases across Cut, Markup, Tablet, Notes/browser workspaces, Paint and export availability. The isolated Windows installation/repair/removal contract passed all seven checks, including Unicode shortcuts, preserving another installation and retaining user files/associations. The first remaining Paint run exposed a test-harness filesystem allow-list issue with shared worktree dependencies; the original failure log is retained, and the harness now allows the resolved dependency directory without weakening product access controls.

The native source acceptance suite completed **20 workflows**, including actual retained Agent ink with both tab and whole-window closure, explicit discard and reopen, a late Notes callback after the first final seal, conflict review, proposal review, checkpoints, Paint draft export after target removal and restart. The controlled late callback represents an already-running producer; ordinary frozen user input remains blocked.

Source evidence is retained under `.verification/`:

- `v0282-unit-final.json` and `v0282-unit-final.log`.
- `v0282-mcp-reopen.json` and `v0282-mcp-reopen.log`.
- `v0282-ui-focused.json`, `v0282-ui-remaining.json`, and `v0282-paint-final.json` (including the original harness failures).
- `v0282-build-final.log`, `v0282-biome-final.log`, and the focused regression logs.
- `upgrade-workflows-cd0524ea-71b4-4cae-9c50-53128021d633/report.json` and PNGs: the final 20/20 native source preflight, explicitly marked `sourceProbe: true`.
- The earlier native source run `upgrade-workflows-050953d0-2e57-492e-b036-0a682c7a29fd` is preserved. Its screenshot exposed overflowing Inspector text that row-rectangle assertions missed. The final harness waits for Glass enhancement and verifies text containment, ellipsis and full accessible labels.

The source preflight reports its base revision and runs the working tree. It is not evidence of a clean packaged identity. Official package acceptance separately runs `verify-windows-release.mjs <exe>` and `verify-upgrade-workflows.mjs <exe>` against the relocated executable. Their reports record product version and the source revision from `huandeng-build.json`. The packager requires a clean matching `editor-v0.28.2` checkout, fingerprints source content before and after the build, and verifies the relocated payload. Installation must use that tested executable.

## Agent-facing context and executable contracts

See [CONTEXT-MANAGEMENT.md](CONTEXT-MANAGEMENT.md), [agent-context-inventory.json](agent-context-inventory.json), [agent-context-review.json](agent-context-review.json) and [engineering-contracts.json](engineering-contracts.json).

The inventory records exact file bytes and hashes, content categories, classification basis and coverage limits. An independent enumeration checked 117 named instruction surfaces. Rechecking the actual runtime text found additional generated and embedded guides that filename-only selection had missed; they are explicitly indexed as mixed source/text surfaces. Source-file byte sizes are not pure prose sizes or measured model exposure.

Root `AGENTS.md` remains a concise entry point. `WEBCHAT.md` removes duplicated execution and configuration prose in favor of the authoritative source/check links. Provisional keyword classification is a navigation aid, not grounds to delete unreviewed evidence. Scientific examples, author accounts, methodological rationale, original audits and negative results stay available on demand.

The contract validator rejects invalid budgets, duplicate identifiers, non-executable prose used as a test reference, malformed check lists and mandatory provisional hypotheses. Missing-resource backoff, lifecycle generations, receipt identity, bounded selection memory and rollback ownership are executable behavior with fault-injection coverage. Unmeasured Glass latency remains a question for profiling rather than a mandatory cause.

## Context ablation and interpretation

The separate [v2 registration](experiments/context-ablation-v2/registration.json) was frozen before workers ran. It uses one bounded software diagnostic task with five deterministic state scenarios and three fresh replicates for each of A/B/C. It is a narrower pilot than the preserved, unrun strict v1 protocol. A contains the preregistered task-relevant baseline material, not the entire repository. B retains evidence/method without existing implementation hypotheses; C supplies the common objective and primary code/data.

The registration hash is `caeeabf2ac0d1ce1038d4fee5e13fda03a412ec7d3714694b27d9cca937d8e77`. The retention rule requires a median paired improvement of at least 5/100, improvement in at least two of three blocks, no critical failure, and eligible exposure/budget audits. The rubric rewards correct state predictions, plausible causal scope, reproducible interventions, independent discovery, alternatives and falsification; it does not reward agreement with existing conclusions.

All nine runs scored 30/30 on the executable state oracle and 70/70 from the independent blinded judge: A, B and C each reached 100/100 in all three blocks. Paired improvements were zero, below the registered five-point threshold. This is a ceiling on a small diagnostic task, not evidence of equivalence or general superiority. The judge recorded no critical failures or observed confirmation-bias indicators; that does not establish the absence of bias.

Six raw outputs exceeded the registered 8,000-byte budget: A 3/3, B 2/3 and C 1/3. Tool-event traces were unavailable for all nine. Exact prompt bytes/hashes are observable; hidden reasoning tokens, immutable model-build identity and complete tool-event isolation are not established by this host. Outputs are retained exactly, without trimming or replacement. Failed eligibility prevents a retention recommendation regardless of scores. The full [context audit and results](CONTEXT-AUDIT-V0282.md) reports every run, budget/exposure findings and paired differences. No scientific hypothesis is proved or disproved by this engineering context pilot.

## Remaining boundaries

- Unfinished Live Drawing is retained in the running writer, not in a new crash-recovery journal. Normal close is protected; an operating-system crash is a different failure mode.
- The original Paint canvas remains recoverable when its original target is removed. A completed save can settle from its durable receipt; a genuinely uncommitted save against a removed target remains a conflict. A clearer retained-target navigation label remains a UI follow-up.
- Some upstream Klecks controls still use the operating-system locale. Host Paint labels follow the application locale.
- Conditional native/hardware checks do not establish universal IME, tablet or frame-time performance. Glass/main-thread cost remains unmeasured.
- The inventory is complete for its declared candidate selection and has explicit reviewed/provisional categories. It does not claim a line-by-line human semantic audit of every archived or third-party guide.
