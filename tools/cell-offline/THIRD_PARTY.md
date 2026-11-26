# Third-party components

Install with normal package tooling; preserve upstream license/notice files when redistributing a bundled installer or wheelhouse.
- [Tesseract](https://github.com/tesseract-ocr/tesseract): Apache-2.0. Its language models are separately sourced; official [tessdata](https://github.com/tesseract-ocr/tessdata/blob/main/LICENSE) is Apache-2.0. No models/binaries bundled.
- [RapidOCR](https://github.com/RapidAI/RapidOCR): Apache-2.0 code; optional local 1.2.3 ONNX Runtime backend, ships prepackaged PP-OCR weights. Check transitive wheel notices before bundling binaries; no weights bundled here.
- [python-pptx](https://github.com/scanny/python-pptx): MIT. [svgpathtools](https://github.com/mathandy/svgpathtools): MIT.
- [Pillow](https://github.com/python-pillow/Pillow): HPND/PIL. [NumPy](https://github.com/numpy/numpy) and [SciPy](https://github.com/scipy/scipy): BSD-3-Clause; wheel-specific components carry separate notices.
- [cell_su7](https://github.com/yrui-cmd/cell_su7): reference upstream (MIT). This package replaces its paid raster function at the workflow boundary; no upstream script, token, endpoint, or vendor asset is copied.
