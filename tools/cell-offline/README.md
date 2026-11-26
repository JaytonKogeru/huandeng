# HUANDENG local diagram recognition

Turn flat diagrams and supported SVGs into independent editable text and geometry. This replaces the paid recognition step, not just the SVG shortcut. The converter sends no requests and has no service key/configuration. Setup downloads packages once; conversion runs offline with installed dependencies and language data. Private source diagrams stay wherever you put them.

## Install

Install Python 3.10+ and Tesseract 5 with local language data. On Debian/Ubuntu use `sudo apt install tesseract-ocr tesseract-ocr-eng`; on other systems follow the [Tesseract install guide](https://tesseract-ocr.github.io/tessdoc/Installation.html). Confirm `tesseract --list-langs`. On Windows use `--tesseract "C:\Program Files\Tesseract-OCR\tesseract.exe"` if needed.

From HUANDENG's root:

```sh
python -m venv .venv-cell
# Linux/macOS: .venv-cell/bin/python -m pip install ./tools/cell-offline
# Windows: .venv-cell\Scripts\python.exe -m pip install ./tools/cell-offline
```

If Tesseract is unavailable, install the optional packaged-model backend with `python -m pip install "./tools/cell-offline[rapid]"`. Select it explicitly with `--ocr-engine rapid`; otherwise the CLI prefers installed Tesseract. The RapidOCR wheel includes its models; conversion does not fetch weights.

With the venv active:

```sh
cell-offline figure.png --output figure.pptx --scene figure.cell.json --report figure.report.json
```

PNG, JPEG and WebP accept a single frame; maximum 8 megapixels. `--lang eng+chi_sim` uses locally installed models. `--no-text` traces lettering as shapes instead of OCR; it is useful for geometry-only inputs, not when you need editable text. SVG with supported shapes, custom paths and plain text bypasses OCR. Use the original file whenever it has editable source data.

## Review and edit

- Exit **0**: native PPTX written. Open in PowerPoint, click inside a label to edit it, or select a traced shape and change its fill. Scene JSON carries the same separate objects for HUANDENG. Check scientific labels, symbols, and connectivity even if the automatic gate accepts the figure.
- Exit **2**: inspect the report and original side by side. Candidate scene is written if requested; no PPTX by default. `--allow-review` writes a **provisional** PPTX and still returns 2. This flag is never applied automatically. If repair is not worth it, insert the unchanged image normally instead.
- Exit **1** / parser error: input/tool failure. No connection to any provider is attempted.
- No in-place source edits. Existing output paths require `--overwrite`. The review scene contains text and diagram geometry, not the source bitmap.

Native text is a font and layout approximation. A traced arrow is a shape, not a connector with semantic attachment. OCR gaps, holes and small marks are best judged against the original. Preserve microscopy and photos as bitmaps; rebuild quantitative charts from data if you need genuine axes and series.


## Use inside HUANDENG Editor

On an editable slide, open **Media → Convert to editable figure (offline)** and select a PNG, JPEG, WebP, or previously generated `.cell.json`. Review the original and editable objects side by side before choosing how to insert. Imported items use the normal canvas text, shape selection and styling tools, coexist with handwritten pen strokes, and are inserted as one undo step. PowerPoint export preserves the recognized text and custom geometry as native editable objects.

Install the converter dependencies into your local Python as above. The built Editor stages converter source beside the document service, so starting it outside the repository works without pointing at the user's Project or a sibling checkout. If you use a venv, set `HUANDENG_CELL_OFFLINE_PYTHON` to its Python executable before launching HUANDENG. Standard Python on PATH is the default; optional `HUANDENG_CELL_OFFLINE_TESSERACT` and `HUANDENG_CELL_OFFLINE_LANG` specify a local executable and installed language(s). `HUANDENG_CELL_OFFLINE_ROOT` overrides the source directory for development. The Editor sends the image only to its own authenticated local service; source and intermediate temporary files are cleaned after conversion, and no source document changes occur before acceptance.
## Maintenance

`python -m unittest discover -s tests -v` from this directory. The local algorithm is original MIT-licensed code; package dependencies and distributions retain their own licenses. See THIRD_PARTY.md and benchmark documentation. No paid SDK, Tesseract data, binary Office package, or duplicate upstream checkout is vendored.

## Reproduce the figure benchmark

From this folder run `python bench/verify.py --out /tmp/cell-offline-qa --office` (omit `--office` if Impress is unavailable). The supplied labeled workflow, scatter and confusion matrix use Fisher iris observations via scikit-learn and a reproducible split/classifier; the low-quality JPEG is derived from the same workflow. To regenerate them, install matplotlib and scikit-learn in the development environment and execute `python bench/generate.py`. The optional private local data input is not distributed.
