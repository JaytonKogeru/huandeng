"""Run corpus conversions and verify editable OOXML plus actual Impress reload.

Run from any directory: python bench/verify.py --out /tmp/cell-qa [--office]
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import unicodedata
import xml.etree.ElementTree as ET
from zipfile import ZipFile
from PIL import Image, ImageFilter
import numpy as np
from pptx import Presentation
from pptx.dml.color import RGBColor

ROOT = Path(__file__).resolve().parent
NS = {'a':'http://schemas.openxmlformats.org/drawingml/2006/main',
      'p':'http://schemas.openxmlformats.org/presentationml/2006/main'}
EDIT = "QA edited label"
MAGENTA = "CB296A"

def reads(pptx):
    counts=Counter()
    labels=[]
    with ZipFile(pptx) as z:
        for name in z.namelist():
            if not re.fullmatch(r'ppt/slides/slide\d+.xml',name): continue
            doc=ET.fromstring(z.read(name))
            counts['pictures']+=len(doc.findall('.//p:pic',NS))
            counts['custom_geometry']+=len(doc.findall('.//a:custGeom',NS))
            counts['preset_geometry']+=len(doc.findall('.//a:prstGeom',NS))
            counts['connectors']+=len(doc.findall('.//p:cxnSp',NS))
            counts['confirmed_edit_fill']+=sum(t.get('val','').upper()==MAGENTA for t in doc.findall('.//p:sp/p:spPr/a:solidFill/a:srgbClr',NS))
            for node in doc.findall('.//p:sp/p:txBody',NS):
                text=' '.join(''.join(t.text or '' for t in q.findall('.//a:t',NS)) for q in node.findall('./a:p',NS))
                if text.strip(): labels.append(text)
    counts['editable_text_boxes']=len(labels)
    return labels,dict(counts)

def normal(t):
    return ' '.join(unicodedata.normalize('NFKC', t).casefold().split())

def inspect_labels(pptx,ref):
    actual,counts=reads(pptx)
    wanted=Counter(map(normal,ref))
    seen=Counter(map(normal,actual))
    have=wanted & seen
    counts.update(critical_exact=sum(have.values()), critical_total=len(ref), critical_missing=dict(wanted-seen), observed_editable_labels=actual)
    return counts

def office(pptx, out, trial):
    """Apply actual native text/shape edits in OOXML. Re-save and reopen those in Impress."""
    if not shutil.which("soffice"): return {'state':'no soffice on PATH'}
    out.mkdir(exist_ok=True,parents=True)
    open_profile=out/'profile'
    def conv(src, format, target, install=open_profile):
        target.mkdir(exist_ok=True,parents=True)
        cmd=['soffice',f'-env:UserInstallation={install.as_uri()}','--headless','--convert-to',format,'--outdir',str(target),str(src)]
        proc=subprocess.run(cmd,timeout=45,capture_output=True,text=True)
        dest=target/(src.stem+'.'+format.split(':')[0])
        if proc.returncode or not dest.is_file():
            raise RuntimeError(proc.stdout+'\n'+proc.stderr)
        return dest
    pdf=conv(pptx,'pdf',out)
    result={'opened_original':True, 'original_render':str(pdf)}
    if not trial:return result
    prs=Presentation(pptx)
    shapes=[s for slide in prs.slides for s in slide.shapes]
    label=next((s for s in shapes if s.has_text_frame and s.text.strip()),None)
    geometry=next((s for s in shapes if s._element.find('.//a:custGeom',NS) is not None),None)
    if label is None or geometry is None:
        return result | {'edit_roundtrip':'skipped: requires editable geometry and text'}
    label.text=EDIT
    geometry.left+=254000
    moved_x=geometry.left
    geometry.fill.solid()
    geometry.fill.fore_color.rgb=RGBColor.from_string(MAGENTA)
    edited=out/'native-edit.pptx'
    prs.save(edited)
    reopened=conv(edited,'pptx:Impress MS PowerPoint 2007 XML',out/'impress-pptx')
    new_labels,new_counts=reads(reopened)
    edited_pdf=conv(reopened,'pdf',out/'reopened-render')
    reopened_shapes=[s for slide in Presentation(reopened).slides for s in slide.shapes]
    moved=any(abs(s.left-moved_x)<1000 and s._element.find('.//a:custGeom',NS) is not None for s in reopened_shapes)
    if EDIT not in new_labels or not moved or new_counts['confirmed_edit_fill']<1:
        raise AssertionError('Office roundtrip lost text, native shape move, or fill edit')
    result.update(edit_roundtrip='passed: native text replacement, shape move, and fill survived Impress PPTX re-save',
                  fill_change_survived=bool(new_counts['confirmed_edit_fill']),
                  reopened_pptx=str(reopened), reopened_render=str(edited_pdf), reopened_counts=new_counts)
    return result

def fidelity(src, rendered_pdf, rendered_png):
    """Render via Poppler, then compare visible ink after 2px registration tolerance."""
    if not shutil.which("pdftoppm"): return {}
    with Image.open(src) as im:
        w,h=im.size
        original=np.asarray(im.convert('RGB'),dtype=np.int16)
    subprocess.run(['pdftoppm','-png','-singlefile','-scale-to-x',str(w),'-scale-to-y',str(h),
                    rendered_pdf,str(rendered_png.with_suffix(''))],check=True,timeout=20)
    with Image.open(rendered_png) as im:
        derived=np.asarray(im.convert('RGB').resize((w,h)),dtype=np.int16)
    a=(255-original).max(axis=2)>30
    b=(255-derived).max(axis=2)>30
    def expand(mask):
        return np.asarray(Image.fromarray(mask).convert('L').filter(ImageFilter.MaxFilter(5)))>0
    expanded=expand(b)
    result={'tolerant_visible_ink_recall':round(float((a & expanded).sum()/max(a.sum(),1)),4),
            'tolerant_visible_ink_precision':round(float((b & expand(a)).sum()/max(b.sum(),1)),4),
            'mean_rgb_absolute_error':round(float(np.abs(original-derived).mean()),3),
            'rendered_png':str(rendered_png)}
    if src.name=='iris-workflow.png':
        # Arrowhead centers from the 720px visual QA reference. Narrow ROIs verify
        # directional heads, not neighboring workflow outlines.
        heads=[('data-right',249,201),('train-diagonal-up',476,176),
               ('test-diagonal-down',479,298),('test-down',580,260)]
        def arrow_recall(x,y):
            x,y=round(x*w/720),round(y*h/450)
            sl=np.s_[y-8:y+8,x-8:x+8]
            aa=((255-original).max(axis=2)>110)[sl]
            bb=expand((255-derived).max(axis=2)>110)[sl]
            return round(float((aa&bb).sum()/max(1,aa.sum())),3)
        result["arrowhead_ink_recall"]={key:arrow_recall(x,y) for key,x,y in heads}
    return result

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--out',type=Path,required=True)
    ap.add_argument('--office',action='store_true')
    ap.add_argument('--strict',action='store_true',help='reject missing required label/geometry on a ready fixture or unflagged degraded input')
    args=ap.parse_args()
    out=args.out.resolve()
    out.mkdir(exist_ok=True,parents=True)
    summary={}
    cases=[(ROOT/'inputs'/name,item) for name,item in json.loads((ROOT/'manifest.json').read_text()).items()]
    for src,item in cases:
        name=src.name
        run=out/src.stem
        run.mkdir(exist_ok=True)
        deck=run/'result.pptx'
        report=run/'report.json'
        if deck.exists() or report.exists():
            raise SystemExit(f'Use a fresh --out directory: {run} already contains a run.')
        cmd=[sys.executable,'-m','cell_offline',str(src),'--output',str(deck),'--report',str(report)]
        p=subprocess.run(cmd,cwd=ROOT.parent,capture_output=True,text=True,timeout=100)
        rec={'exit':p.returncode, 'normal_pptx_exists':deck.exists(), 'expected':item['expected'],'output':p.stdout[-3000:],'stderr':p.stderr[-3000:]}
        if report.exists(): rec['report']=json.loads(report.read_text())
        if deck.exists():
            rec.update(inspect_labels(deck,item['critical_labels']))
            if args.office:
                rec['office']=office(deck,run/'office',item['expected']=='ready')
        elif p.returncode==2:
            candidate=run/'provisional.pptx'
            trial=list(cmd)
            trial[trial.index(str(deck))]=str(candidate)
            trial[trial.index(str(report))]=str(run/'provisional-report.json')
            q=subprocess.run(trial+['--allow-review'],cwd=ROOT.parent,capture_output=True,text=True,timeout=100)
            rec['review_candidate_exit']=q.returncode
            if candidate.exists():
                rec['review_candidate_inspection']=inspect_labels(candidate,item['critical_labels'])
                if args.office:
                    rec['office_review']=office(candidate,run/'office-review',item['expected']=='ready')
        office_result=rec.get('office') or rec.get('office_review')
        if office_result and office_result.get('original_render'):
            rec['fidelity']=fidelity(src,office_result['original_render'],run/'original-office-render.png')
        summary[name]=rec
        print(name, p.returncode, rec.get('critical_exact'), '/',rec.get('critical_total'), rec.get('custom_geometry'))
    (out/'summary.json').write_text(json.dumps(summary,indent=2,ensure_ascii=False)+'\n')
    if any(x['exit'] not in (0,2) for x in summary.values()):
        raise SystemExit(1)
    if args.strict:
        expected=summary['iris-workflow.png']
        degraded=summary['iris-workflow-degraded.jpg']
        if (any(r['expected']=='review' and (r['exit']!=2 or r['normal_pptx_exists']) for r in summary.values()) or
                expected['exit'] or expected.get('critical_exact')!=expected.get('critical_total') or
                expected.get('pictures',-1) or expected.get('custom_geometry',0)<4 or
                degraded['exit']!=2 or
                (args.office and (not expected.get('office',{}).get('edit_roundtrip','').startswith('passed') or
                                  min(expected.get('fidelity',{}).get('arrowhead_ink_recall',{'absent':0}).values())<.9))):
            raise SystemExit('Release acceptance failed. See summary.json.')

if __name__=='__main__':main()
