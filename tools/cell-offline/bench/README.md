# Raster-to-editable benchmark

Run from the project root with the converter installed, plus LibreOffice Impress
and Poppler for the optional actual rendered-output checks:

```sh
python bench/verify.py --out ./qa-results --office --strict
```

The fixture renders are original re-plots from Fisher's Iris research measurements
as distributed by [scikit-learn](https://scikit-learn.org/stable/modules/generated/sklearn.datasets.load_iris.html)
and an original workflow diagram of the actual stratified split and classifier
run used to generate the matrix, adapted from the workflow in the
[scikit-learn example](https://scikit-learn.org/stable/auto_examples/model_selection/plot_confusion_matrix.html).
Manifest ground truth was derived from the source charts, not OCR outputs.
Regenerate public fixtures with `python bench/generate.py` after obtaining
Matplotlib and scikit-learn; pre-rendered fixtures need neither package.

The accepted clean workflow must contain all seven independently editable
labels, at least four custom geometries, no raster pictures, and four
visually preserved arrowheads. The degraded JPEG must require review.
The dense plot and the confusion matrix are documented review cases rather
than release passes. Review cases are checked twice: default must decline a
normal export, then the explicit provisional export is rendered for comparison.

`--office` opens and renders every resulting PPTX with Impress. It modifies
actual native slide objects (text, position and fill) programmatically on a
copy of the clean ready deck, performs an Impress PPTX save/reopen, then
checks those values and renders again. This is a headless office roundtrip;
it does not drive a GUI or exercise Microsoft PowerPoint. Comparing pixel masks
is supplementary: high ink overlap can coexist with outlined/missing editable
labels, especially on colored charts.

The reference image shows the source on the left and actual Impress output
on the right, before the edit test. "Custom geometry" here means separately
editable PowerPoint freeforms, not semantic connectors or a live data chart.
