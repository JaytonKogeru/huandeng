# HUANDENG 0.28.0 - Editor coherence candidate

Base: 0.27.0 consolidated source plus capsule optics fix (468caf9).
This branch is a local upgrade candidate, not a published release.

Implemented:
- Paint and Markup draft protection across save, navigation, output and close; explicit Markup recovery/exit; Paint sessions retain their original document and require explicit exit.
- Paint-local keyboard ownership, stable language-change lifecycle, input composition/interaction cleanup.
- Resource revision selection survives cache hit, rollback and ticket refresh.
- Cut import target validation, empty override/span cleanup, loading state and export result cleanup.
- File-size request limits accommodate encoded image/video payloads; missing figure output returns a typed error.
- Reduced empty chrome, visible resource navigation, semantic warnings and narrower canvas focus indication.
- Consolidated glass selection tracking, Classic-mode observer shutdown, authoritative panel widths, appearance-aware desktop surfaces and project dialogs.
- Existing capsule optics fix retained; no new dependencies.

Verification recorded during implementation: TypeScript and release checks passed; resource refresh browser tests 3/3; Paint integrated PSD test 1/1; Cut/locale focused tests 8/8; native contracts 28/28. A full unit run initially found two missing translated messages in one coverage test (1697 passed, 1 failed, 13 skipped); translations were fixed and focused tests passed. Final candidate requires fresh packaging and regression checks. Real native Paint menu behavior, all AGY edge cases and full UX redesign are not asserted complete until independently verified.
