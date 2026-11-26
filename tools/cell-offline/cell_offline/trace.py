"""Offline tracing for flat-color diagrams. SPDX-License-Identifier: MIT."""

from collections import defaultdict
import math

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage


def _palette(rgb):
    """Find background and common ink colors without treating antialiasing as ink."""
    h, w = rgb.shape[:2]
    border = np.concatenate((rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]))
    rounded = (border // 12).astype(np.uint32)
    packed = rounded @ np.array([1024, 32, 1], np.uint32)
    peak = int(np.argmax(np.bincount(packed)))
    bg = np.median(border[packed == peak], axis=0).astype(np.uint8)
    q = Image.fromarray(rgb).quantize(colors=48, method=Image.Quantize.FASTOCTREE,
                                    dither=Image.Dither.NONE)
    colors = np.asarray(q.getpalette(), dtype=np.int32).reshape(-1, 3)
    indices = np.asarray(q)
    freqs = np.bincount(indices.ravel(), minlength=256)
    # Flat interiors strongly support a palette entry. Mixed edge colors are
    # useful for measuring error, but should not become tiny editable objects.
    centered = rgb[1:-1, 1:-1].astype(np.int16)
    close = [np.max(np.abs(centered - v), axis=2) <= 9
             for v in (rgb[:-2, 1:-1], rgb[2:, 1:-1], rgb[1:-1, :-2], rgb[1:-1, 2:])]
    stable = np.bincount(indices[1:-1, 1:-1][sum(c.astype(np.uint8) for c in close) >= 3],
                         minlength=256)
    frequencies = sorted(((int(freqs[ix]), ix) for ix in np.flatnonzero(freqs)),
                         key=lambda item: (int(stable[item[1]]), item[0]), reverse=True)
    ink = []
    bg_i = bg.astype(np.int32)
    # Median/color quantization alone can merge real light panels into paper.
    # Flat exact-color runs recover them cheaply; never infer pale geometry
    # from a sparse cloud of JPEG or antialiased pixels.
    sample = rgb[::2, ::2].astype(np.uint32)
    packed = sample @ np.array([65536, 256, 1], np.uint32)
    codes, counts = np.unique(packed, return_counts=True)
    for ix in np.argsort(counts)[-16:][::-1]:
        code, count = int(codes[ix]), int(counts[ix])
        color = np.array([code >> 16, (code >> 8) & 255, code & 255], np.int32)
        dist_bg = np.sum((color - bg_i) ** 2)
        if count < max(20, packed.size * (.003 if dist_bg < 30 ** 2 else .0015)) or dist_bg < 11 ** 2:
            continue
        gap = 11 if dist_bg < 30 ** 2 else 27
        if any(np.sum((c - color) ** 2) < gap ** 2 for c in ink):
            continue
        ink.append(color)
    for count, ix in frequencies:
        color = colors[ix]
        if count < max(8, h * w * 0.00002):
            continue
        if np.sum((color - bg_i) ** 2) < 30 ** 2:
            continue
        # Many quantized colors of a photograph are legitimate; never silently
        # squeeze all of them into a small palette and call the result accepted.
        if any(np.sum((c - color) ** 2) < 33 ** 2 for c in ink):
            continue
        if ink and stable[ix] < max(8, count * .16):
            bases = [bg_i, *ink]
            blends = [a + np.clip(float((color-a) @ (b-a)) / float((b-a) @ (b-a)), 0, 1) * (b-a)
                      for i, a in enumerate(bases) for b in bases[i+1:]]
            if any(np.sum((color - c) ** 2) < 23 ** 2 for c in blends):
                continue
        ink.append(color)
    return bg_i, ink


def _edges(mask):
    """Walk clockwise pixel boundaries: preserves islands and opposing hole winding."""
    h, w = mask.shape
    padded = np.pad(mask, 1)
    edges = defaultdict(list)
    for dy, dx, a, b in ((-1, 0, (0, 0), (1, 0)), (0, 1, (1, 0), (1, 1)),
                         (1, 0, (1, 1), (0, 1)), (0, -1, (0, 1), (0, 0))):
        neighbor = padded[1 + dy:1 + dy + h, 1 + dx:1 + dx + w]
        for y, x in np.argwhere(mask & ~neighbor).tolist():
            edges[(x + a[0], y + a[1])].append((x + b[0], y + b[1]))
    while edges:
        start = current = next(iter(edges))
        previous = None
        points = [start]
        while True:
            options = edges[current]
            if len(options) > 1 and previous is not None:
                dx, dy = current[0] - previous[0], current[1] - previous[1]
                turn_right = (current[0] - dy, current[1] + dx)
                nxt = turn_right if turn_right in options else options[0]
                options.remove(nxt)
            else:
                nxt = options.pop()
            if not options:
                del edges[current]
            if nxt == start:
                break
            points.append(nxt)
            previous, current = current, nxt
        p = np.asarray(points, dtype=np.float64)
        area = float(np.sum(p[:, 0] * np.roll(p[:, 1], -1) -
                            p[:, 1] * np.roll(p[:, 0], -1))) / 2
        if abs(area) >= 2:
            yield p, area


def _rdp(p, tolerance):
    """Iterative Douglas-Peucker simplification with finite line-segment error."""
    keep = {0, len(p) - 1}
    stack = [(0, len(p) - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        delta = p[j] - p[i]
        rel = p[i + 1:j] - p[i]
        norm2 = float(delta @ delta)
        along = np.clip(np.sum(rel * delta, axis=1) / norm2, 0, 1) if norm2 else np.zeros(len(rel))
        offsets = rel - along[:, None] * delta
        ds = np.sum(offsets ** 2, axis=1)
        k = int(np.argmax(ds))
        if ds[k] > tolerance ** 2:
            k += i + 1
            keep.add(k)
            stack.extend(((i, k), (k, j)))
    return p[sorted(keep)]


def _commands(p, offset):
    # Split closed loop at a distant point so RDP doesn't reduce a shape to a line.
    pivot = int(np.argmax(((p - p[0]) ** 2).sum(axis=1)))
    tidy = lambda tol: np.concatenate((_rdp(p[:pivot+1], tol)[:-1],
                                     _rdp(np.concatenate((p[pivot:], p[:1])), tol)[:-1]))
    simple = tidy(.9)
    if len(simple) < 3:
        simple = tidy(.40)
    if len(simple) < 3:
        return [], []
    p = simple + offset
    advance = np.roll(p, -1, axis=0) - p
    lengths = np.linalg.norm(advance, axis=1)
    unit = advance / lengths[:, None]
    cos_turn = np.sum(unit * np.roll(unit, 1, axis=0), axis=1)
    vertices = p.tolist()
    cmds = [['M', vertices[0]]]
    render = [vertices[0]]
    for i, a in enumerate(p):
        j = (i + 1) % len(p)
        b = p[j]
        # Smooth well-supported arcs only; keep corners and narrow strokes crisp.
        if len(p) >= 5 and lengths[i] >= 2 and cos_turn[i] > .70 and cos_turn[j] > .70:
            t1 = unit[i - 1] + unit[i]
            t2 = unit[i] + unit[j]
            # Bound handle length so cleanup cannot introduce a large visual swing.
            hint = min(lengths[i] / 3, max(1, math.sqrt(lengths[i])))
            c = a + t1 / np.linalg.norm(t1) * hint
            d = b - t2 / np.linalg.norm(t2) * hint
            cmds.append(['C', c.tolist(), d.tolist(), vertices[j]])
            for t in (.125, .25, .375, .5, .625, .75, .875, 1.):
                u = 1-t
                render.append((u**3*a + 3*u*u*t*c + 3*u*t*t*d + t**3*b).tolist())
        else:
            cmds.append(['L', vertices[j]])
            render.append(vertices[j])
    return cmds + [['Z']], render


def _rect(x0, y0, x1, y1, name, fill):
    return {'kind': 'rect', 'name': name, 'bounds': [x0, y0, x1-x0, y1-y0],
            'fill': fill, 'stroke': 'none', 'strokeWidth': 1}


def trace(rgb: np.ndarray) -> tuple[list[dict], dict]:
    """Return editable scene atoms and trace metrics for one RGB image.

    Input should have accepted OCR glyphs removed by the caller. Coverage and IoU
    use the remaining foreground against sampled paths, not a semantic claim.
    """
    if rgb.ndim != 3 or rgb.shape[2] != 3 or rgb.dtype != np.uint8:
        raise ValueError('Geometry input must be uint8 RGB pixels')
    h, w = rgb.shape[:2]
    if min(h, w) < 3 or h * w > 12_000_000:
        raise ValueError('Trace needs a 3-pixel minimum side and at most 12 megapixels')
    bg, ink = _palette(rgb)
    warnings = []
    rgb16 = rgb.astype(np.int16)

    def dist(color):
        delta = rgb16 - np.asarray(color, dtype=np.int16)
        squares = np.square(delta, dtype=np.int32)
        return squares.sum(axis=2, dtype=np.int32)

    bg_distance = dist(bg)
    detail_foreground = bg_distance > 38 ** 2
    pale_colors = [np.linalg.norm(color - bg) for color in ink if np.linalg.norm(color - bg) < 38]
    threshold = min([38, *(max(7, d * .58) for d in pale_colors)])
    foreground = bg_distance > threshold ** 2
    fg_total = int(foreground.sum())
    best, labels = bg_distance.copy(), np.zeros((h, w), dtype=np.uint8)
    for index, color in enumerate(ink[:20], 1):
        errors = dist(color)
        use = errors < best
        best[use], labels[use] = errors[use], index
    labels[best > 110 ** 2] = 0
    p50 = float(np.median(np.sqrt(best[foreground]))) if fg_total else 0.
    unstable = float(np.count_nonzero(foreground & (best > 62 ** 2)) / fg_total) if fg_total else 0.
    flat_fraction = float(np.count_nonzero(foreground & (best <= 7 ** 2)) / fg_total) if fg_total else 1.
    if len(ink) > 20 or unstable > 0.19 or (len(ink) >= 5 and flat_fraction < .44):
        warnings.append('High color variation: likely photo, texture, gradient, or degraded input.')

    atoms, points, omitted, curved, holes = [], 0, 0, 0, 0
    seen = np.zeros((h, w), dtype=bool)
    bg_hex = '#%02x%02x%02x' % tuple(bg)
    if bg_hex != '#ffffff':
        atoms.append(_rect(0, 0, w, h, 'Background', bg_hex))
    for index, color in enumerate(ink[:20], 1):
        fill = '#%02x%02x%02x' % tuple(color)
        ccs, num = ndimage.label(labels == index)
        if not num:
            continue
        counts = np.bincount(ccs.ravel())
        boxes = ndimage.find_objects(ccs)
        # Trace largest regions first; maintain a complexity ceiling for PPTX.
        for cc in sorted(range(1, num+1), key=lambda x: counts[x], reverse=True):
            if counts[cc] < min(18, max(7, int(min(h, w) * .027))):
                continue
            if len(atoms) >= 950 or points > 70000:
                omitted += 1
                continue
            sy, sx = boxes[cc-1]
            x0, x1, y0, y1 = sx.start, sx.stop, sy.start, sy.stop
            pixel_mask = ccs[sy, sx] == cc
            name = f'Geometry {len(atoms) + 1}'
            if int(counts[cc]) == (x1-x0)*(y1-y0):
                atoms.append(_rect(x0, y0, x1, y1, name, fill))
                seen[sy, sx] = True
                points += 4
                continue
            contours, paths = [], []
            for p, area in _edges(pixel_mask):
                cmds, poly = _commands(p, np.array([x0, y0]))
                if cmds:
                    contours.append(cmds)
                    paths.append((poly, area))
            npoints = sum(len(cmd) - 1 for contour in contours for cmd in contour)
            if not contours or npoints > 12000:
                omitted += 1
                continue
            coords = np.array([point for contour in contours for cmd in contour for point in cmd[1:]])
            xy, hi = coords.min(axis=0), coords.max(axis=0)
            atoms.append({'kind': 'path', 'name': name,
                          'bounds': [*xy.tolist(), *(hi-xy).tolist()],
                          'fill': fill, 'stroke': 'none', 'strokeWidth': 1,
                          'contours': contours})
            points += npoints
            curved += sum(cmd[0] == 'C' for contour in contours for cmd in contour)
            holes += sum(area < 0 for _, area in paths)

            # Supersample only the mask for this object's rendering measurement.
            padded_box = (max(0, x0-2), max(0, y0-2), min(w, x1+2), min(h, y1+2))
            xa, ya, xb, yb = padded_box
            mask = Image.new('1', (2*(xb-xa), 2*(yb-ya)))
            draw = ImageDraw.Draw(mask)
            for poly, area in sorted(paths, key=lambda s: abs(s[1]), reverse=True):
                draw.polygon([(round(2*(x-xa)), round(2*(y-ya))) for x,y in poly],
                             fill=int(area > 0))
            seen[ya:yb, xa:xb] |= np.asarray(mask)[1::2, 1::2]

    true = int((seen & foreground).sum())
    iou = true / max(1, int((seen | foreground).sum()))
    coverage = true / max(1, fg_total)
    detail_count = int(detail_foreground.sum())
    detail_coverage = (float(np.sum(seen & detail_foreground)) / detail_count
                       if detail_count else coverage)
    nobjects = len(atoms) - (bg_hex != '#ffffff')
    if not nobjects:
        warnings.append('No editable foreground geometry found.')
    if min(coverage, detail_coverage) < .87 or iou < .75:
        warnings.append('Vector outlines miss or add significant foreground pixels.')
    if omitted:
        warnings.append('Complexity ceiling reached; some regions were omitted.')
    if nobjects > 350:
        warnings.append('Fragmented trace: many small regions may be inappropriate for editing.')
    return atoms, {'warnings': warnings, 'foregroundCoverage': round(coverage, 4),
                   'foregroundIoU': round(iou, 4), 'detailCoverage': round(detail_coverage, 4), 'medianColorError': round(p50, 2),
                   'meanColorError': round(float(np.sqrt(best[foreground]).mean()), 2) if fg_total else 0.,
                   'unstableRatio': round(unstable, 4), 'flatColorFraction': round(flat_fraction, 4), 'points': points, 'curves': curved,
                   'holes': holes, 'objects': nobjects, 'omittedRegions': omitted,
                   'palette': ['#%02x%02x%02x' % tuple(c) for c in ink[:20]], 'background': bg_hex}
