# SPDX-License-Identifier: MIT
"""Local bitmap/SVG to native PPTX and optional editable scene file."""
import argparse
import json
import os
import sys
import tempfile
import subprocess
from pathlib import Path
import xml.etree.ElementTree as ET

import numpy as np
from PIL import Image, ImageOps

from .ocr import recognize
from .pptx import parse, write_pptx


def atomic(path, writer):
    fd, name = tempfile.mkstemp(dir=path.parent, prefix=".cell-", suffix=path.suffix)
    os.close(fd)
    try:
        writer(Path(name))
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def write_json(path, data):
    atomic(path, lambda p: p.write_text(json.dumps(data,ensure_ascii=False,indent=2,allow_nan=False)+"\n",encoding="utf-8"))


def run(args):
    source = args.input
    report = dict(version=1, input=source.name, engine="offline", status="ready", warnings=[])
    if source.suffix.lower()==".svg":
        scene = parse(source)
        report["engine"]="direct-svg"
    else:
        from .trace import trace
        with Image.open(source) as image:
            if image.format not in {"PNG","JPEG","WEBP"}:
                raise ValueError("Use PNG, JPEG, WebP or a supported SVG")
            w,h = image.size
            if min(w,h)<16 or max(w,h)>6000 or w*h>8_000_000 or getattr(image,"n_frames",1)!=1:
                raise ValueError("Use a single frame, 16–6000 px per side, max 8 megapixels")
            image = ImageOps.exif_transpose(image).convert("RGBA")
            white = Image.new("RGBA",image.size,"white")
            rgb = np.asarray(Image.alpha_composite(white,image).convert("RGB"))
        h,w = rgb.shape[:2]
        report["dimensions"]=[w,h]
        if args.no_text:
            cleaned, texts, ocr = rgb, [], {"recognized":[],"unresolved":[],"skipped":True}
        else:
            cleaned,texts,ocr = recognize(rgb,args.lang,args.tesseract,args.min_confidence,args.psm,args.ocr_engine)
        atoms,geometry = trace(cleaned)
        report.update(ocr=ocr,geometry=geometry)
        report["warnings"].extend(geometry.get("warnings",[]))
        if ocr["unresolved"]:
            report["warnings"].append("Some text may overlap artwork or be misread; review bounding boxes.")
        if min(w,h)<320:
            report["warnings"].append("Small image: check tiny symbols and thin lines against the original.")
        if not (atoms or texts):
            report["warnings"].append("No editable objects were recovered.")
        scene = {"version":1,"viewBox":[0,0,w,h],"atoms":atoms+texts}
    report["objectCount"]=len(scene["atoms"])
    if report["warnings"]:
        report["status"]="review"
    scene["review"]={"status":report["status"],"warnings":report["warnings"]}
    # Preview never replaces the original. Reviewed candidates require an explicit flag to export.
    if args.scene:
        write_json(args.scene,scene)
    if report["status"]=="ready" or args.allow_review:
        atomic(args.output,lambda path:write_pptx(scene,path))
        report["output"]=args.output.name
    if args.report:
        write_json(args.report, report)
    print(json.dumps(report, ensure_ascii=False, allow_nan=False))
    return 2 if report["status"]=="review" else 0


def main(argv=None):
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("input",type=Path)
    p.add_argument("--output","--pptx",required=True,type=Path)
    p.add_argument("--scene",type=Path,help="editable .cell.json with review status")
    p.add_argument("--report",type=Path,help="OCR boxes, metrics and review reasons")
    p.add_argument("--lang",default="eng",help="installed Tesseract languages, e.g. eng+chi_sim")
    p.add_argument("--ocr-engine",choices=("auto","tesseract","rapid"),default="auto",help="local OCR engine; auto uses installed Tesseract first")
    p.add_argument("--tesseract",default="tesseract",help="local executable; no shell or external service")
    p.add_argument("--min-confidence",type=float,default=75)
    p.add_argument("--psm",type=int,choices=(3,6,11,12),default=11)
    p.add_argument("--no-text",action="store_true",help="trace text as outlines, without OCR")
    p.add_argument("--allow-review",action="store_true",help="explicitly export provisional PPTX when review needed (exit 2)")
    p.add_argument("--overwrite",action="store_true",help="allow replacing an existing output, never the input")
    args=p.parse_args(argv)
    dest=[x for x in [args.output,args.report,args.scene] if x]
    if len({x.resolve() for x in [args.input,*dest]})!=len(dest)+1:
        p.error("Input and outputs must be distinct")
    if not 0<=args.min_confidence<=100: p.error("--min-confidence must be 0–100")
    if args.output.suffix.lower()!=".pptx": p.error("--output requires .pptx")
    if any(x.exists() for x in dest) and not args.overwrite:
        p.error("An output exists; choose a new destination or --overwrite")
    try:
        return run(args)
    except (OSError,ValueError,ET.ParseError,subprocess.TimeoutExpired) as e:
        print(f"cell-offline: {e}",file=sys.stderr)
        return 1

if __name__=="__main__":
    raise SystemExit(main())
