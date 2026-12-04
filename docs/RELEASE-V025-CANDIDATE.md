# HUANDENG Editor 0.25.0 - release candidate

Source candidate (2026-12-05, Australia/Sydney), based on main 7f3245a. Not an official release or installed upgrade.

## Editorial standard v8

Eight readable themes, 23 stable rule IDs and one canonical registry. The public root guide, Skill reference and MCP/CLI runtime guide are generated from the same bytes. The registry distinguishes small edits from new multi-page work, requires real Editor inspection, preserves scientific source data and author constraints, and calls for independent audience-perspective review of substantial teaching/research decks. Simulated audience review is not real user testing. The deterministic authoring gate remains revision-bound and is not proof of visual quality.

Scientific figures retain their original source; review converted labels, values, arrows and native objects before acceptance. Use original quantitative data when available. The offline converter remains a reviewed approximation, not a data-recovery or automatic aesthetic-quality guarantee.

## Engineering

Resolve clean-checkout template Skill links by running the existing canonical Skill mirror before the root code check. Fix the new editable figure dialog warning keys, formatting/import ordering, and custom shape export narrowing without changing the document schema. Add a hosted offline converter unit-test job.

## Verified on THUG (isolated worktree)

- Locked offline dependency install succeeded. Full repository Biome check: exit 0 (48 nonblocking style infos).
- Product/release and canonical standard checks passed; core typecheck passed.
- Focused tests: 11 passed. Full unit suite: 147 files, 1,550 tests passed, 1 skipped, 0 failed.
- Core build passed with existing virtual-module/TypeScript warnings; native contract tests: 26 passed.
- An initial Python run failed only on missing svgpathtools; a separate venv with svgpathtools 1.8.0 was created and the repeat passed all 4 converter tests. The hosted job installs the package-declared dependencies before testing.

- Strict raster-to-editable benchmark using the installed RapidOCR fallback passed: clean workflow 7/7 critical labels and 14 native custom geometries; degraded JPEG, confusion matrix and scatter plot correctly returned review-required. LibreOffice was unavailable on this machine, so the Office save/reopen benchmark was not run.
- A self-contained Windows development-channel candidate package was built from clean source 0299ea8 with pinned Electron 45.3.1. Not a signed or official release package. Packaged Windows smoke: 9/9; native workspace/review/restart workflows: 9/9. The synthetic science fixture screenshot was visually inspected in the actual Editor: the equation, chart, vector figure and editable shape rendered. It is a functional fixture, not an independently authored scientific presentation.

## Scope and remaining acceptance

The original THUG worktree is untouched. Its two independent local commits (image refresh and Liquid Glass preview) and uncommitted example decks are not included in this candidate. No published tag, asset, or installed Editor has been changed. Hosted CI for the final candidate and official clean-tag package remain release requirements. A separate independent audience review of a real scientific deck is still outstanding; do not claim improved perceptual slide quality from these engineering tests.
