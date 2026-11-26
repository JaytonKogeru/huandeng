# Local editable figure recognition

Open **Editable figure** in the Editor toolbar and choose a PNG, JPEG or WebP. Inspect the preview before inserting the recovered paths and text. For a fragile result, keep the original image. To use a previously reviewed scene or one produced by the CLI, choose a `.cell.json` file in the same dialog.

The [offline recognizer](../tools/cell-offline/README.md) also converts directly to editable PowerPoint. On setup, install its local dependencies and OCR support as described there. The Editor build includes source for the converter; it does not download OCR weights, ask for an API token, or fall back to a remote service. The tools and benchmark are in the HUANDENG source tree and do not use any sibling checkout.

The public comparison distinguishes a clean workflow diagram from a degraded JPEG, scatter plot, and confusion matrix. Critical text and actual arrows matter more than raw path count. Use the source chart data when available; keep photographs as images.

Reproduce the public comparison from `tools/cell-offline` with `python bench/verify.py --out <new-results-folder> --office --strict` and installed LibreOffice. This checks review gating, exact labels, native geometry, and the real Impress save/reopen.
