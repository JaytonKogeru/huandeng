# Local editable figure recognition

Open **Editable figure** in the Editor toolbar and choose a PNG, JPEG or WebP. Inspect the preview before inserting the recovered paths and text. For a fragile result, keep the original image. To use a previously reviewed scene or one produced by the CLI, choose a `.cell.json` file in the same dialog.

The [offline recognizer](../tools/cell-offline/README.md) also converts directly to editable PowerPoint. On setup, install its local dependencies and OCR support as described there. The Editor build includes source for the converter; it does not download OCR weights, ask for an API token, or fall back to a remote service. The tools and benchmark are in the HUANDENG source tree and do not use any sibling checkout.

The public comparison distinguishes a clean workflow diagram from a degraded JPEG, scatter plot, and confusion matrix. Critical text and actual arrows matter more than raw path count. Use the source chart data when available; keep photographs as images.

Reproduce the public comparison from `tools/cell-offline` with `python bench/verify.py --out <new-results-folder> --office --strict` and installed LibreOffice. This checks review gating, exact labels, native geometry, and the real Impress save/reopen.

## Integrated source and historical evidence

| Component | Where HUANDENG owns its integration |
| --- | --- |
| cell_su7 paid raster recognition | Replaced by the local recognizer. No upstream checkout, cloud SDK, API token, or service download is needed. |
| Local OCR and color tracing | Source, tests, benchmark and third-party notices under `tools/cell-offline`; normal package dependencies, no sibling repository reads. |
| Klecks brush engine | The in-tree build (`packages/core/scripts/build-paint.mjs`) fetches a pinned revision in transient build output, applies in-tree patches and copies the consumed bundle and license notices. It removes the temporary checkout. The running Editor does not use another checkout. |
| OpenPPTD equations | Three consumed modules, provenance and MIT notice already under `packages/core/src/pptd/vendor/open-pptd`. No whole external checkout is needed. |
| DeepSeek client adapters | Build recipes and plugin sources in this tree; generated client plugins install independently. |
| Old design/worktree experiments and legacy research | History/evidence, not build or runtime inputs. Existing user directories were not moved or deleted. |

A fresh build may fetch packages and the pinned Klecks source. Daily Editor use and local bitmap recognition do not fetch builds or model weights. Private QA inputs and downloaded runtime binaries are not Git content.

### Historical end-to-end validation (2026-11-26; not a new integrated-build result)

- The public Fisher Iris workflow PNG produced 7/7 exact editable labels and 29 independent shapes (14 custom freeforms), including all four arrows and the four pale panels. Conversion succeeded with the socket/connect system calls blocked in Linux (Tesseract) and using installed local models on Windows (RapidOCR).
- The clean workflow passed the actual Editor insertion flow: review before any slide mutation; insert, undo/redo, save/reopen, edit text on canvas, continue with an existing pen stroke, save/reopen again.
- The Editor's exported PPTX opened in Microsoft PowerPoint 16, with 7 text boxes, 15 freeforms including the human pen stroke, and no pictures. Editing text, moving a freeform, changing its color, saving and reopening preserved all three changes. LibreOffice Impress also passed native PPTX editing/reopen on standalone output.
- The degraded JPEG, scatter chart and confusion matrix entered review. These are useful as negative controls: do not accept a result simply because it contains vectors. Where a graph has available data, rebuild it as a chart rather than inferring a data series from colors. A photo should usually stay as an image.

Run the reproducible public comparison locally from `tools/cell-offline`: `python bench/verify.py --out <new-results-folder> --office --strict`. This harness checks ready/review, exact labels, native Office element structure and local arrowhead retention. The Office switch uses installed LibreOffice.
