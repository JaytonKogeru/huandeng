# SPDX-License-Identifier: MIT
"""Editable OCR lines, with conservative text removal on locally flat backgrounds."""
import csv
import io
import statistics
import shutil
import subprocess
from collections import defaultdict

import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt


def _scan(img, language, executable, psm, origin=(0,0), factor=1):
    stream = io.BytesIO()
    img.resize((img.width*factor,img.height*factor),Image.Resampling.LANCZOS).save(stream,format="PNG")
    result = subprocess.run(
        [executable,"stdin","stdout","-l",language,"--psm",str(psm),"tsv"],
        input=stream.getvalue(),capture_output=True,timeout=30,check=False,
    )
    if result.returncode:
        raise ValueError("Tesseract failed (check executable and installed language data): " +
                         result.stderr.decode(errors="replace").strip()[:500])
    rows=defaultdict(list)
    for row in csv.DictReader(io.StringIO(result.stdout.decode("utf-8")),delimiter="\t"):
        if row.get("level")!="5" or not (row.get("text") or "").strip():
            continue
        k=tuple(row[key] for key in ("page_num","block_num","par_num","line_num"))
        x,y,u,v=map(lambda name:int(row[name]),("left","top","width","height"))
        row["box"]=(origin[0]+x//factor,origin[1]+y//factor,
                    (x+u+factor-1)//factor-x//factor,(y+v+factor-1)//factor-y//factor)
        rows[k].append(row)
    return list(rows.values())


def _box(group):
    boxes=[row["box"] for row in group]
    return min(x for x,_,_,_ in boxes), min(y for _,y,_,_ in boxes), \
           max(x+w for x,_,w,_ in boxes), max(y+h for _,y,_,h in boxes)


def _flat_panels(rgb):
    # Separate typography from surrounding arrows/borders in filled label boxes.
    # Limit both CPU work and false positives from photographic texture.
    from scipy.ndimage import label, find_objects
    h,w=rgb.shape[:2]
    packed = rgb[:,:,0].astype(np.uint32)*65536+rgb[:,:,1].astype(np.uint32)*256+rgb[:,:,2]
    colors,counts=np.unique(packed[::2,::2],return_counts=True)
    panels=[]
    for index in np.argsort(counts)[-8:][::-1]:
        if counts[index]<w*h*.001:
            continue
        matrix,n=label(packed==colors[index])
        regions=find_objects(matrix)
        sizes=np.bincount(matrix.ravel())
        for i,region in enumerate(regions,1):
            if region is None:
                continue
            sy,sx=region
            x0,x1,y0,y1=sx.start,sx.stop,sy.start,sy.stop
            bw,bh=x1-x0,y1-y0
            if (bw<54 or bh<22 or bw<bh*.7 or bw>8*bh or
                bw*bh>w*h*.19 or sizes[i]/(bw*bh)<.69):
                continue
            if not (x0>0 and y0>0 and x1<w and y1<h):
                continue
            inset=max(4,min(14,round(bh*.08)))
            panels.append((x0+inset,y0+inset,x1-inset,y1-inset))
    return panels[:12]


def _rapid_groups(img):
    try:
        from rapidocr_onnxruntime import RapidOCR
    except ImportError as e:
        raise ValueError("Install Tesseract or the optional [rapid] OCR package.") from e
    # Packaged ONNX files only; RapidOCR 1.x runs the recognizer without fetching models.
    stream=io.BytesIO()
    img.save(stream,format="PNG")
    reader=RapidOCR()
    result,_=reader(stream.getvalue())
    groups=[]
    for points,label,confidence in result or ():
        pts=np.asarray(points,float)
        if pts.shape!=(4,2) or not np.isfinite(pts).all() or not label.strip():
            continue
        lo=np.floor(pts.min(axis=0)).astype(int)
        hi=np.ceil(pts.max(axis=0)).astype(int)
        angle=np.degrees(np.arctan2(pts[1,1]-pts[0,1],pts[1,0]-pts[0,0]))
        groups.append([{"text":label,"conf":100*float(confidence),
                        "box":(*map(int,lo),*map(int,hi-lo)),
                        "rotated":abs(angle)>10}])
    return groups


def recognize(rgb, language, executable, min_confidence, psm=11, engine="auto"):
    h,w=rgb.shape[:2]
    img=Image.fromarray(rgb)
    if engine=="auto":
        engine="tesseract" if shutil.which(executable) else "rapid"
    if engine=="rapid":
        if language!="eng":
            raise ValueError("Install Tesseract language data to select --lang explicitly; RapidOCR uses its bundled vocabulary.")
        groups=_rapid_groups(img)
    else:
        groups=_scan(img,language,executable,psm,factor=2 if max(w,h)<1500 else 1)
    if engine=="tesseract" and psm in (11,12):
        for box in _flat_panels(rgb):
            recovered=_scan(img.crop(box),language,executable,7,box[:2],factor=2)
            for group in recovered:
                if min(float(r["conf"]) for r in group) < max(77,min_confidence):
                    continue
                a,b,c,d=_box(group)
                if (c-a)*(d-b) > (box[2]-box[0])*(box[3]-box[1])*.8:
                    continue
                def overlaps(item):
                    x,y,X,Y=_box(item)
                    return max(0,min(c,X)-max(a,x))*max(0,min(d,Y)-max(b,y)) > .22*min((c-a)*(d-b),(X-x)*(Y-y))
                groups=[item for item in groups if not overlaps(item)]
                groups.append(group)
    cleaned = rgb.copy()
    atoms, found, uncertain = [], [], []
    for group in groups:
        # A weak word flags its whole line: never silently truncate a scientific label.
        content = " ".join(r["text"].strip() for r in group)
        confidence = min(float(r["conf"]) for r in group)
        boxes = [r["box"] for r in group]
        x0,y0,x1,y1=_box(group)
        x0,y0,x1,y1=max(0,x0),max(0,y0),min(w,x1),min(h,y1)
        record = {"text": content, "confidence": round(confidence, 1), "box": [x0,y0,x1-x0,y1-y0]}
        if any(r.get("rotated") for r in group):
            uncertain.append({**record,"reason":"rotated-text"})
            continue
        if confidence < min_confidence or len(content) > 300 or min(x1-x0, y1-y0) < 3:
            uncertain.append({**record, "reason": "low-confidence-or-small"})
            continue
        left, right, top, bottom = max(0,x0-3), min(w,x1+3), max(0,y0-3), min(h,y1+3)
        crop = rgb[top:bottom, left:right].astype(np.int32)
        ring = np.concatenate((crop[0],crop[-1],crop[:,0],crop[:,-1]))
        bg = np.median(ring, axis=0).astype(int)
        ring_delta = np.linalg.norm(ring-bg, axis=1)
        if (ring_delta > 30).mean() > .12:
            uncertain.append({**record, "reason": "text-overlaps-geometry"})
            continue
        flat = crop.reshape(-1,3)
        delta = np.linalg.norm(flat-bg, axis=1)
        strongest = flat[delta >= max(30, np.quantile(delta,.85))]
        if not len(strongest):
            uncertain.append({**record, "reason": "text-color-ambiguous"})
            continue
        # Uniform replacement is allowed only when the ring test shows a flat panel.
        fill = np.median(strongest,axis=0).astype(int)
        cleaned[top:bottom, left:right] = bg.astype(np.uint8)
        cap_height=statistics.median(t for _,_,_,t in boxes)
        # Estimate heavy text from interior stroke thickness, independently of point size.
        mask=(np.linalg.norm(crop-bg,axis=2)>max(42,np.linalg.norm(fill-bg)*.6))
        if engine=="rapid" and mask.any():
            gy,gx=np.nonzero(mask)
            x0,y0=left+int(gx.min()),top+int(gy.min())
            cap_height=int(gy.max()-gy.min()+1)
        size=cap_height*1.28
        bold=cap_height>=16 and bool(mask.any()) and np.quantile(distance_transform_edt(mask)[mask],.9)/cap_height>.07
        atoms.append({"kind":"text", "name":f"Text: {content[:40]}", "text":content,
                      "position":[x0,y0+size*.83], "size":size, "font":"Arial",
                      "align":"start", "bold":bool(bold), "fill":"#%02x%02x%02x"%tuple(fill),
                      "box":record["box"], "confidence":record["confidence"]})
        found.append(record)
    return cleaned, atoms, {"recognized":found, "unresolved":uncertain,"engine":engine}
