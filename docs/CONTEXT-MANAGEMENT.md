# Context and engineering evidence

The v0.28.2 maintenance work adopts executable checks for observed failures. Root instructions contain project judgment and links; package scripts and CI define the operations. The scientific record, engineering rationale, rejected approaches, and negative results remain available on demand.

## Inventory and classification

Run `pnpm context:inventory` to rebuild [the complete candidate list](agent-context-inventory.json), including exact byte sizes and content hashes. `pnpm check:context` checks freshness, the root loading budget, executable contract references, and the separation of provisional questions from required invariants.

The index covers documentation regardless of filename or directory, including example evidence, source notes, changelogs, agent-facing generated guides, structured context records, and every manually classified path. It lists exclusions for vendor/dependency documents, license notices and executable test fixtures; its own generated output is excluded to avoid self-hashing. A manually reviewed path overrides those category exclusions. Actual runtime MCP descriptions, Story/operations guides, the generated editorial guide and new-project instruction template are explicitly indexed as mixed sources; their reported bytes include code or configuration, not only prompt text.

File byte sizes and hashes retain the exact contents, including existing line endings. Symbolic links, including Windows Git placeholders and links to skill directories, record their type, target path, and the exact bytes and hash of that path. The index does not follow those links or count their target contents again; canonical documents remain separate entries.

The five classes are recorded in [engineering contracts](engineering-contracts.json). [Section-level decisions](agent-context-review.json) record what was preserved, shortened or moved to executable checks and why. The inventory reports separate counts for file-level review, keyword candidates and link references; `completeManualSemanticAudit` remains false. Keywords are search aids, not a semantic audit: a file may contain evidence, requirements and hypotheses together. `entryPoint` identifies a root guide filename. It does not say an agent loaded it, and this index does not measure exposure or tokens. It does not authorize deleting a scientific passage.

| Material | Treatment |
| --- | --- |
| Commands, layouts and configuration already expressed by code | Link to the executable source; remove redundant root prose. |
| Mechanically enforceable behavior | Validate at the owning boundary and add a regression for the observed failure. |
| Evidence, method rationale, decision history and negative results | Preserve the source and index it. |
| Hypotheses and unresolved performance explanations | Keep an explicit provisional status and a falsifying measurement. |
| Irreducible project or author judgment | Keep it concise and scoped. |

The former root guide is preserved at [editor-v0.28.0](https://github.com/JaytonKogeru/huandeng/blob/editor-v0.28.0/AGENTS.md). Removing its duplicated commands and outdated framework assignment is an ownership and consistency cleanup. It is not an experimental finding that less context improves engineering.

## Evaluation before promoting more default context

[The original v1 design](experiments/context-ablation-v1.json) remains unrun. Its strict tool isolation, immutable model/build and measured compute controls have not been supplied by this host. [The separate v2 registration](experiments/context-ablation-v2/registration.json) defines a bounded diagnostic pilot: one fixed software task, three fresh workers per A/B/C condition, exact supplied packets, an executable state oracle and a blinded judge. Its [freeze record](experiments/context-ablation-v2/freeze.json) predates all worker outputs. It records missing observations explicitly and does not claim that prompt instructions disable tools or measure hidden token usage. No score or retention claim should be inferred from the inventory or from passing product tests.

Frozen packets and verbatim worker outputs under `docs/experiments/context-ablation-v2/` are excluded only from automatic formatting in Biome. Reformatting would change the audited input/output bytes and hashes. Narrow `.gitattributes` entries also disable text conversion for frozen inputs, raw results and their three frozen harness scripts, preserving identical Git blob and checkout bytes. Parsing, scoring, immutable-input checks and exposure validation remain executable; this exception does not disable source linting.

The registered rule evaluates the tested context bundles. It cannot identify the effect of an individual item; an item-level causal claim needs a comparison that isolates that item. Routine factual corrections, concise project judgment and necessary executable checks do not require this pilot. A failed or inconclusive treatment changes how its bundle is loaded; it does not erase evidence or refute a scientific hypothesis. Report the limits of the tested tasks before extending a result to future work.

The [completed v0.28.2 context audit and pilot](CONTEXT-AUDIT-V0282.md) records all nine workers and the independent blinded judge. All nine scored 100/100 under the fixed rubric, a ceiling; six exceeded the output budget and independent tool traces were unavailable. No bundle met the retention rule or exposure eligibility. The records remain on demand; this result adds no mandatory context and supports no claim of equivalence or scientific mechanism.

## Refactoring

This release extracts the close coordinator, selection leases, draft acknowledgement and bounded Cut viewport where real state transitions need them. After reliability gates and packaged workflows pass, the next larger cleanup should separate the large editor route into scope/navigation, document mutations, and workspace surfaces, while retaining the same event-level regression cases. Use actual coupled failures or repeated implementation as the trigger. Glass rendering and broad canvas performance changes require measured latency and CPU evidence first.

## Evidence map

- Release status and unresolved measurements: [v0.28.1](RELEASE-V0281-RELIABILITY.md).
- Original release architecture and decisions: [v0.28.0](RELEASE-V028-COHERENCE.md).
- User-facing interaction rationale: [Desktop Interaction](DESKTOP-INTERACTION.md).
- Scientific authoring context: [Story](STORY.md), [Editorial Standard](../EDITORIAL-STANDARD.md), and project-local evidence and instructions.
