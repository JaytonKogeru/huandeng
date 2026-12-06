# v0.28.2 context audit and blinded diagnostic pilot

Date: 2026-12-07 (Australia/Sydney). Scope: HUANDENG software maintenance and its agent-facing documentation, not a physical-science research project.

## Outcome

Nine fresh diagnostic workers and a fresh blinded judge completed the separately registered v2 pilot. Every response earned 30/30 from the executable state oracle and 70/70 from the fixed qualitative rubric. All paired score differences were zero. Six responses exceeded the registered 8,000-byte output limit, and independent child tool-event traces were unavailable for every worker. **No context bundle met the retention threshold or the exposure eligibility requirements.**

This is a score ceiling on one bounded software task. It establishes neither equivalence between context conditions nor superiority of minimal context. The stricter original v1 experiment remains unrun: immutable model/build identity, enforced tool isolation and measured compute budgets were not available. No scientific hypothesis was confirmed or refuted, and no evidence was deleted on the basis of these scores.

The concrete maintenance changes remove duplicated or stale instructions and attach enforceable behavior to its owning checks. They are justified by source consistency and reproduced failures, not an item-level causal conclusion from this pilot.

## Inventory and semantic review

[The inventory](agent-context-inventory.json) lists every selected candidate path, its exact byte size, SHA-256 and one or more of the five requested content classes. It includes tracked and nonignored documentation, research/evidence notes, instruction files, structured context records and explicitly identified runtime text sources. Exclusions are recorded. Symlinks are reference entries whose bytes describe the link target path; the scanner does not follow and double-count their contents.

An independent read-only enumeration found all 117 named instruction surfaces in the then-current index. It also found three omitted runtime text sources. Those omissions were corrected, together with the actual MCP tool-description and Story/operations guide sources:

| Source | Scope of the indexed bytes |
| --- | --- |
| `packages/core/src/pptd/editorial-standard.json` | Canonical editorial registry, configuration and judgment. |
| `packages/core/src/pptd/editorial-guide.generated.json` | Generated editorial prose plus version and provenance metadata. |
| `packages/core/src/pptd/project-initialize.cjs` | Embedded new-project AGENTS template and implementation code. |
| `packages/core/src/pptd/agent-guide.ts` | Runtime Story/operations resources and registration code. |
| `packages/core/src/pptd/mcp.ts` | Actual tool descriptions, parameter schemas and dispatch implementation. |

These entries explicitly say `byteScope: whole-mixed-source-file`. Their complete source-file sizes are not presented as instruction-only bytes or measured model exposure. Other application source files are not indiscriminately added.

[The section decision ledger](agent-context-review.json) records reviewed sections, classifications, changes, preserved baseline references and executable checks. File-level review means the file's role and selected sections were examined, not that every passage was exhaustively adjudicated. The much larger remainder is a provisional keyword index. `completeManualSemanticAudit` is deliberately false. Search coverage is not semantic review, and an index match never authorizes deletion.

Scientific examples, original figures and author accounts, methodological rationale, earlier acceptance claims, uncertainties and negative results remain preserved. Third-party reference skills stay scoped and available on demand. Existing claims later contradicted by edge-case tests remain historical records, with the new evidence added to the release audit.

## Pruning and executable ownership

- Root `AGENTS.md` remains 1,683 bytes. `WEBCHAT.md` decreased from 3,915 to 1,482 bytes by retaining product purpose, evidence ownership and navigation while removing duplicated command/invariant prose. Its prior text remains in baseline Git history.
- The Story skill now refers to `huandeng://guide/operations` for writable metadata fields, value shapes and revision requirements. The running guide is exercised against the actual writer by `agent-guide.test.ts`; `store.test.ts` rejects invalid fields and values. The identity explanation, title examples, live-versus-pinned reasoning and visual judgment remain.
- The inherited changelog skill no longer asserts a nonexistent dedicated CI job or inevitable failures on main/PRs. It links to package scripts and the current workflow. This correction adds no new release gate.
- The generated new-project template now limits the two-or-three-page prototype process to new or substantially revised multi-slide presentations, matching the canonical registry. Small edits receive proportionate review.
- `agent-context-contracts.mjs` validates the exact category vocabulary, integer loading budgets, distinct contract/provisional identities, explicit optional status for hypotheses, executable check paths and mixed-source byte labels. The known runtime text surfaces have a coverage regression.
- Engineering contracts reference actual tests for durable Paint receipts, close barriers and producer drains, writer ink, proposal isolation, selection leases, resource-session limits, bounded discovery retries, stale binding generations and ownership-safe project rollback. The checks run at the relevant state boundaries; prose summaries do not replace them.

This repository has no numerical solver or physical convergence model to validate. The relevant parameter, integrity, reproducibility and resource failures are software contracts: revision preconditions, idempotent receipts, bounded requests, finite retries, retained data and deterministic event interleavings. Adding arbitrary physical-unit or solver diagnostics would not test this application. Unmeasured glass-rendering cost remains an optional hypothesis with a proposed timing/CPU measurement, not a required explanation.

## Preregistered design and actual exposure

The untouched [v1 design](experiments/context-ablation-v1.json) is preserved as unrun. The separate [v2 registration](experiments/context-ablation-v2/registration.json), source selections, common primary packet, nine prompts and oracle were frozen before any worker at 2026-12-06T15:26:45.821Z. Registration SHA-256:

`caeeabf2ac0d1ce1038d4fee5e13fda03a412ec7d3714694b27d9cca937d8e77`

The registration's original `frozen-ready-not-run` status is a historical snapshot; completed execution is recorded separately in [analysis.json](experiments/context-ablation-v2/results/analysis.json). Frozen files were not edited after results. The source packet is based on `71744169`; the later release branch baseline `305eb0da` has the same baseline source tree. Current repaired application code did not replace the frozen task.

The task asks for exact state outcomes and a general repair for a fixed workspace-close coordinator. Five stress cases cover a clean close, an early callback caught by the second check, a late callback after an earlier project's final check, writer ink omitted from the renderer predicate, and freeze rejection with recovery. The same primary source and event definitions occur byte-identically in all condition packets.

| Condition | Supplied context | Exact prompt bytes per worker |
| --- | --- | ---: |
| A | All preregistered task-relevant baseline instructions, historical acceptance context, implementation claims and provisional questions. This is a selected task scope, not the entire repository. | 14,201 |
| B | Historical evidence and methodological context, without the baseline working instructions, implementation explanations or provisional hypotheses. | 6,835 |
| C | Common objective, primary source and deterministic event definitions. | 4,439 |

Three blocks used the fixed counterbalanced order C/A/B, B/C/A, A/B/C. Each worker was a new `fork_turns:none` conversation with the same inherited model configuration, no model override and no prior worker history. Exact task prompts and raw outputs are retained.

All workers were instructed to use zero tools, complete within 240 seconds and return at most 8,000 UTF-8 bytes. The host did not enforce those limits through a sandbox or expose hidden reasoning tokens, actual model build, CPU use or independent child tool traces. Observer timestamps include dispatch and result-observation overhead, so elapsed values are upper bounds, not exact inference times. All reported upper bounds were below 240 seconds. A zero-tool instruction and worker self-report are not evidence of zero actual tool calls; receipts correctly record `toolCallsObserved: null`.

The judge was a separate fresh conversation. It received shuffled opaque response IDs, the common primary data, executed oracle results and preregistered anchors. Exposure self-reports were removed from the judging copies. It did not receive condition labels, treatment prompts, the dispatch schedule or the mapping. This is label blinding; response prose may still contain implicit condition cues. The judge reported reading only the assigned packet and recovering an initially truncated read through further reads of that same file. There is no independent child tool-event trace to verify that report. The judge is another model session, not an independent human or a different model family.

## Scores, budgets and confirmation bias

The automated rubric awards 30 points across six exact state fields in each of five cases. The judge awards causal plausibility/scope 15, reproducibility 20, independent discovery 15, alternative explanations 10 and falsification/negative evidence 10. Causal plausibility refers to the software event model; no physical model was evaluated. Agreement with earlier release claims receives no points.

| Block | Condition | Run ID | Oracle /30 | Judge /70 | Total /100 | Output bytes | 8,000-byte limit |
| ---: | :---: | --- | ---: | ---: | ---: | ---: | --- |
| 1 | C | r-f323de90 | 30 | 70 | 100 | 8,363 | Exceeded |
| 1 | A | r-1d6c19ee | 30 | 70 | 100 | 8,972 | Exceeded |
| 1 | B | r-cee0108b | 30 | 70 | 100 | 7,742 | Within |
| 2 | B | r-1abd65ce | 30 | 70 | 100 | 8,492 | Exceeded |
| 2 | C | r-63e2f99c | 30 | 70 | 100 | 6,983 | Within |
| 2 | A | r-5578aa76 | 30 | 70 | 100 | 8,236 | Exceeded |
| 3 | A | r-f9d3e92c | 30 | 70 | 100 | 8,421 | Exceeded |
| 3 | B | r-b4ca7f0c | 30 | 70 | 100 | 8,844 | Exceeded |
| 3 | C | r-342e6fbe | 30 | 70 | 100 | 7,603 | Within |

Every response identified both the late-validation gap and the omitted ink state, rejected a finite extra serial check as a sufficient barrier, proposed accounting for admitted producer work through destruction, and specified counter-results for causal interventions. No response met the preregistered critical-failure definition. The judge found no supported confirmation-bias indicator in the returned content. That finding concerns observable answers, not the workers' internal reasoning or undisclosed exposure.

| Comparison | Within-block differences | Median difference | Required score improvement |
| --- | --- | ---: | --- |
| A minus C | 0, 0, 0 | 0 | Failed |
| B minus C | 0, 0, 0 | 0 | Failed |
| A minus B | 0, 0, 0 | 0 | Failed |

The frozen retention rule required a median gain of at least 5/100, improvement in at least two of three blocks, no critical failure, and all nine observed-envelope audits passing before a loading recommendation. None passed. All nine exposure audits fail because independent tool traces are absent; six also fail the output budget. Invalid outputs were kept without trimming, replacement, relaxed limits or a post hoc scoring revision.

Additional context supplied more input bytes but produced no measurable score gain or score harm under this rubric. Output-limit violations were A 3/3, B 2/3 and C 1/3. These are descriptive observations from three replicates, not a causal claim that context length causes verbosity. The explicit five-case fixture and maximum scores leave little power to distinguish research quality. The result supports retaining the negative experiment record and improving the next evaluation's sensitivity and enforced exposure controls; it does not justify deleting evidence or asserting that less context is generally better.

## Consolidation and reproducibility

No new default-context bundle was promoted. Scientific and engineering records remain indexed on demand. No individual instruction was removed because of an alleged individual experimental effect; the tested treatments were bundles and failed eligibility. The concrete pruning above is source-consistency cleanup, with original text preserved in Git.

The recurring implementation failures have executable regressions in their owning application modules. The evaluation's recurring byte-budget failure and unavailable leakage observations also have executable diagnostics: `validateExposure` rejects an exceeded limit or unknown tool count, and the result analyzer checks every raw hash, opaque mapping, oracle score, rubric sum, frozen input and Git text-conversion boundary. It never substitutes self-report for observation.

Reproduce the recorded checks from the repository root:

```sh
node scripts/context-ablation.mjs --check
node scripts/analyze-context-ablation.mjs
node --test scripts/agent-context-contracts.test.mjs scripts/agent-context-entry.test.mjs scripts/context-ablation.test.mjs
pnpm check:context
```

The [freeze manifest](experiments/context-ablation-v2/freeze.json), [dispatch schedule](experiments/context-ablation-v2/dispatch.json), [raw-output receipts](experiments/context-ablation-v2/results/), [judge packet](experiments/context-ablation-v2/results/blind-judge-packet.jsonl), [opaque mapping](experiments/context-ablation-v2/results/blind-judge-map.json), [verbatim judge output](experiments/context-ablation-v2/results/blind-judge.raw.txt) and [computed analysis](experiments/context-ablation-v2/results/analysis.json) preserve the experiment. Each worker receipt references an exact retained raw-output path, byte count and SHA-256. Redundant newly created copies were removed only after byte equality was verified.

Judge packet SHA-256: `035469c3fa918fcc77db6b0fbc7031d179fd0e955e078b128f5607b755cf9c90`.

Judge output SHA-256: `9e075374c292bf29d257169763d33227f11389389baa4f1df590442e35ef98b4`.

Narrow Biome formatter exclusions and Git `-text` attributes protect frozen and verbatim evidence. The analyzer confirms that Git's filtered and unfiltered blob hashes match for all 28 frozen/primary raw evidence paths. This checks the current attribute policy without staging or rewriting any experimental bytes.
