"""Local, deliberately restricted SVG-to-native-PPTX bridge. SPDX-License-Identifier: MIT."""
import argparse, json, re, xml.etree.ElementTree as ET
from pathlib import Path
from math import isfinite
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Pt

SVG = '{http://www.w3.org/2000/svg}'
NUM = r'[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?'
LIMIT=2048
TAGS={
 'svg': {'viewBox','width','height'}, 'g': {'id'},
 'rect': {'id','x','y','width','height','fill','stroke','stroke-width'},
 'ellipse': {'id','cx','cy','rx','ry','fill','stroke','stroke-width'},
 'path': {'id','d','fill','fill-rule','stroke','stroke-width'},
 'text': {'id','x','y','fill','font-size','font-family','font-weight','text-anchor'},
}
def fail(message): raise ValueError(message)
def number(raw):
    if not re.fullmatch(NUM,raw or ''): fail(f'Expected unitless coordinate, found {raw!r}')
    x=float(raw)
    if not isfinite(x) or abs(x)>100_000: fail('Coordinate out of range')
    return x

def parse(source):
    raw=source.read_bytes()
    if len(raw)>300_000 or re.search(br'<!|<\?|&(?!(?:amp|lt|gt|quot|apos);)',raw): fail('Unsupported markup or oversized source')
    root=ET.fromstring(raw)
    if root.tag!=SVG+'svg': fail('Root must be SVG')
    view=list(map(number,root.get('viewBox','').replace(',',' ').split()))
    if len(view)!=4 or min(view[2:])<1 or max(view[2:])>5000: fail('Require bounded viewBox')
    atoms=[]
    def visit(e):
        tag=e.tag.removeprefix(SVG)
        if e.tag!=SVG+tag or tag not in TAGS or (tag=='svg' and e is not root): fail(f'Unsupported tag: {e.tag}')
        extra=set(e.attrib)-TAGS[tag]
        if extra: fail(f'{tag}: unsupported attributes {sorted(extra)}')
        if tag in ('svg','g'):
            for child in e: visit(child)
            return
        if len(e): fail(f'{tag}: nested content unsupported')
        a={'kind':tag,'name':e.get('id',f'{tag}-{len(atoms)+1}')}
        ink=e.get('stroke','none')
        fill=e.get('fill','#000000')
        for color in (ink,fill):
            if color!='none' and not re.fullmatch(r'#[0-9A-Fa-f]{6}',color): fail(f'Unsupported color {color}')
        a.update(fill=fill,stroke=ink,strokeWidth=number(e.get('stroke-width','1')))
        if a['strokeWidth']<=0: fail('Stroke must be positive')
        if tag=='rect': a['bounds']=[number(e.get(k)) for k in ('x','y','width','height')]
        if tag=='ellipse':
            x,y,rx,ry=map(lambda k:number(e.get(k)),('cx','cy','rx','ry'))
            a['bounds']=[x-rx,y-ry,2*rx,2*ry]
        if tag=='path':
            try:
                from svgpathtools import parse_path, Line, CubicBezier, QuadraticBezier
            except ImportError as err:
                raise ValueError('Install the svgpathtools dependency for direct SVG paths.') from err
            if e.get('fill-rule','nonzero')!='nonzero': fail('Only nonzero compound fills supported')
            data=e.get('d','')
            leftovers=re.sub(NUM,'',data)
            if re.search(r'[^MLCQZmlcqz,\s]',leftovers) or not data.strip(): fail('Path supports M/L/Q/C/Z only')
            pp=parse_path(data)
            if not pp or len(pp)>LIMIT: fail('Invalid path or point cap exceeded')
            a['contours']=[]
            # Preserve explicit close commands, even for contours which explicitly line back.
            parts=re.split(r'(?=[Mm])',data)
            subs=pp.continuous_subpaths()
            parts=[p for p in parts if p.strip()]
            if len(parts)!=len(subs): fail('Ambiguous subpath split')
            for segment,spec in zip(subs,parts):
                def xy(z):
                    return [number(str(z.real)),number(str(z.imag))]
                start=xy(segment[0].start)
                cmds=[['M',start]]
                for s in segment:
                    if isinstance(s,Line): cmds.append(['L',xy(s.end)])
                    elif isinstance(s,CubicBezier): cmds.append(['C',xy(s.control1),xy(s.control2),xy(s.end)])
                    elif isinstance(s,QuadraticBezier):
                        cmds.append(['C',xy(s.start+2*(s.control-s.start)/3),xy(s.end+2*(s.control-s.end)/3),xy(s.end)])
                    else: fail('Unsupported segment')
                if spec.rstrip()[-1] in 'zZ': cmds.append(['Z'])
                a['contours'].append(cmds)
            x,X,y,Y=pp.bbox();a['bounds']=[x,y,max(.1,X-x),max(.1,Y-y)]
        if tag=='text':
            a['position']=[number(e.get(k)) for k in ('x','y')]
            a['size']=number(e.get('font-size','16'))
            a['font']=e.get('font-family','Liberation Sans')
            a['text']=e.text or ''
            a['align']=e.get('text-anchor','start')
            weight=e.get('font-weight','normal')
            if weight not in ('normal','bold','400','700') or a['align'] not in ('start','middle','end') or fill=='none': fail('Unsupported text style')
            if not a['text'] or len(a['text'])>1000 or not 1<=a['size']<=200 or '\n' in a['text']: fail('Use one editable line per text atom')
            a['bold']=weight in ('bold','700')
        if a.get('bounds') and min(a['bounds'][2:])<=0: fail('Nonpositive bounds')
        atoms.append(a)
        if len(atoms)>LIMIT: fail('Object cap exceeded')
    visit(root)
    return {'version':1,'viewBox':view,'atoms':atoms}

def color(s):
    return RGBColor.from_string(s[1:].upper())

def xml(tag,**attrs):
    e=OxmlElement('a:'+tag)
    for k,v in attrs.items(): e.set(k,str(v))
    return e

def write_pptx(scene,output):
    x0,y0,w,h=scene['viewBox']
    # SVG unit to 0.75pt by CSS 96 DPI.
    k=min(.75, 3000 / max(w,h))
    prs=Presentation()
    prs.slide_width,prs.slide_height=Pt(w*k),Pt(h*k)
    slide=prs.slides.add_slide(prs.slide_layouts[6])
    for a in scene['atoms']:
        kind=a['kind']
        if kind=='text':
            x,y=a['position'];sz=a['size']
            width=min(w,max(sz*2,len(a['text'])*sz*.78))
            if a.get('box'):
                width=min(w,max(width,a['box'][2]*1.15))
            x-=width*{'start':0,'middle':.5,'end':1}[a['align']]
            shape=slide.shapes.add_textbox(Pt((x-x0)*k),Pt((y-y0-sz)*k),Pt(width*k),Pt(sz*1.4*k))
            t=shape.text_frame
            t.margin_left=t.margin_right=t.margin_top=t.margin_bottom=0
            t.vertical_anchor=MSO_ANCHOR.TOP;t.word_wrap=False
            p=t.paragraphs[0]
            p.alignment={'start':PP_ALIGN.LEFT,'middle':PP_ALIGN.CENTER,'end':PP_ALIGN.RIGHT}[a['align']]
            r=p.add_run();r.text=a['text'];r.font.name=a['font'];r.font.size=Pt(sz*k)
            r.font.bold=a['bold'];r.font.color.rgb=color(a['fill'])
        else:
            x,y,bw,bh=a['bounds']
            shape=slide.shapes.add_shape(MSO_SHAPE.OVAL if kind=='ellipse' else MSO_SHAPE.RECTANGLE,Pt((x-x0)*k),Pt((y-y0)*k),Pt(bw*k),Pt(bh*k))
            if kind=='path':
                props=shape._element.spPr; old=props.prstGeom; index=props.index(old); props.remove(old)
                g=xml('custGeom');props.insert(index,g)
                for child in ('avLst','gdLst','ahLst','cxnLst'): g.append(xml(child))
                g.append(xml('rect',l='l',t='t',r='r',b='b'))
                pl=xml('pathLst');g.append(pl)
                path=xml('path',w=round(bw*1000),h=round(bh*1000));pl.append(path)
                for contour in a['contours']:
                    for cmd,*pts in contour:
                        op=xml({'M':'moveTo','L':'lnTo','C':'cubicBezTo','Z':'close'}[cmd]);path.append(op)
                        for px,py in pts: op.append(xml('pt',x=round((px-x)*1000),y=round((py-y)*1000)))
            # Reconstructed shapes carry explicit styling; do not inherit the Office theme shadow.
            style=shape._element.find('{http://schemas.openxmlformats.org/presentationml/2006/main}style')
            if style is not None: shape._element.remove(style)
            if a['fill']=='none': shape.fill.background()
            else: shape.fill.solid();shape.fill.fore_color.rgb=color(a['fill'])
            if a['stroke']=='none': shape.line.fill.background()
            else: shape.line.color.rgb=color(a['stroke']);shape.line.width=Pt(a['strokeWidth']*k)
        shape.name=a['name']
    prs.save(output)

def main():
    p=argparse.ArgumentParser()
    p.add_argument('source',type=Path);p.add_argument('--pptx',type=Path);p.add_argument('--scene',type=Path)
    a=p.parse_args()
    if not (a.pptx or a.scene): p.error('Supply --pptx or --scene')
    try: scene=parse(a.source)
    except (ValueError,ET.ParseError) as err: p.error(str(err))
    if a.scene:a.scene.write_text(json.dumps(scene,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
    if a.pptx:write_pptx(scene,a.pptx)
if __name__=='__main__':main()
