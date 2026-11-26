import type { PptdElement } from '../../pptd/types';

export const MAX_FIGURE_BYTES = 8 * 1024 * 1024;
type Rect = [number, number, number, number];
const record = (x: unknown): Record<string, unknown> => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('Invalid figure record.');
  return x as Record<string, unknown>;
};
function tuple(x: unknown, n: number) {
  if (
    !Array.isArray(x) ||
    x.length !== n ||
    !x.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 100000)
  )
    throw new Error('Invalid figure coordinates.');
  return x as number[];
}
function color(value: unknown) {
  if (value === 'none' || value === undefined) return undefined;
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value))
    throw new Error('Invalid figure color.');
  return value;
}
export function readLocalFigure(raw: string, page: [number, number]) {
  const input = record(JSON.parse(raw));
  const [vx, vy, vw, vh] = tuple(input.viewBox, 4);
  if (
    input.version !== 1 ||
    vw <= 0 ||
    vh <= 0 ||
    !Array.isArray(input.atoms) ||
    input.atoms.length > 1500
  )
    throw new Error('Unsupported local figure.');
  const review = input.review === undefined ? undefined : record(input.review);
  if (!input.atoms.length && review?.status !== 'review')
    throw new Error('No editable figure objects.');
  if (review?.status !== undefined && !['ready', 'review'].includes(String(review.status)))
    throw new Error('Unknown figure review status.');
  const scale = Math.min((page[0] * 0.75) / vw, (page[1] * 0.75) / vh);
  const xOffset = (page[0] - vw * scale) / 2;
  const yOffset = (page[1] - vh * scale) / 2;
  const place = (x: number, y: number, w: number, h: number): Rect => [
    (x - vx) * scale + xOffset,
    (y - vy) * scale + yOffset,
    Math.max(0.01, w * scale),
    Math.max(0.01, h * scale),
  ];
  let commandCount = 0;
  let textCount = 0;
  const elements: PptdElement[] = input.atoms.map((rawAtom, index) => {
    const a = record(rawAtom);
    const fill = color(a.fill);
    const stroke = color(a.stroke);
    const name = typeof a.name === 'string' ? a.name.slice(0, 120) : 'Figure item ' + (index + 1);
    const elementId = 'figure-' + crypto.randomUUID();
    if (a.kind === 'text') {
      textCount++;
      const [x, baseline] = tuple(a.position, 2);
      const [size] = tuple([a.size], 1);
      if (size <= 0 || typeof a.text !== 'string' || !a.text.trim() || a.text.length > 4000)
        throw new Error('Invalid figure text.');
      const box = a.box === undefined ? undefined : tuple(a.box, 4);
      const align = a.align === 'middle' ? 'center' : a.align === 'end' ? 'right' : 'left';
      const w = Math.max(box?.[2] ?? 0, a.text.length * size * 0.58, size);
      return {
        elementId,
        elementType: 'text',
        name,
        bounds: place(
          box?.[0] ?? x - (align === 'center' ? w / 2 : align === 'right' ? w : 0),
          baseline - size * 0.91,
          w + size * 0.09,
          Math.max(box?.[3] ?? 0, size * 1.25),
        ),
        content: {
          text: a.text,
          fontSize: size * scale,
          color: fill ?? '#111111',
          fontFamily:
            typeof a.font === 'string' && /^[\p{L}\p{N} ,_-]{1,100}$/u.test(a.font)
              ? a.font
              : 'Arial',
          bold: a.bold === true,
          align: [align, 'top'],
          wrap: false,
        },
      };
    }
    const [x, y, w, h] = tuple(a.bounds, 4);
    if (w < 0 || h < 0 || (!w && !h) || (!fill && !stroke))
      throw new Error('Invalid figure shape.');
    const shape: PptdElement = {
      elementId,
      elementType: 'shape',
      name,
      bounds: place(x, y, w, h),
      ...(fill ? { fill: { type: 'solid', color: fill } } : {}),
      ...(stroke
        ? {
            border: {
              color: stroke,
              width: Math.max(0.05, Math.min(100, tuple([a.strokeWidth ?? 1], 1)[0] * scale)),
            },
          }
        : {}),
    };
    if (a.kind === 'ellipse' || a.kind === 'rect') return { ...shape, shapeName: a.kind };
    if (a.kind !== 'path' || !Array.isArray(a.contours) || !a.contours.length)
      throw new Error('Unsupported figure shape.');
    const path = a.contours
      .map((contour) => {
        if (!Array.isArray(contour) || contour.length < 2) throw new Error('Empty figure contour.');
        return contour
          .map((cmd, i) => {
            if (
              ++commandCount > 70000 ||
              !Array.isArray(cmd) ||
              (i === 0 && cmd[0] !== 'M') ||
              (i !== 0 && cmd[0] === 'M')
            )
              throw new Error('Invalid figure contour.');
            const [op, ...points] = cmd;
            if (
              !(op === 'M' || op === 'L' || op === 'C' || op === 'Q' || op === 'Z') ||
              points.length !== (op === 'C' ? 3 : op === 'Q' ? 2 : op === 'Z' ? 0 : 1) ||
              (op === 'Z' && i !== contour.length - 1)
            )
              throw new Error('Invalid figure path command.');
            return [
              op,
              ...points.flatMap((p) => {
                const [px, py] = tuple(p, 2);
                return [Number((px - x).toFixed(4)), Number((py - y).toFixed(4))];
              }),
            ].join(' ');
          })
          .join(' ');
      })
      .join(' ');
    return { ...shape, shapeName: 'custom', viewBox: [Math.max(0.01, w), Math.max(0.01, h)], path };
  });
  const warnings = (Array.isArray(review?.warnings) ? review.warnings : [])
    .filter((w): w is string => typeof w === 'string')
    .slice(0, 10)
    .map((w) => w.slice(0, 300));
  const previewBounds: Rect = [xOffset, yOffset, vw * scale, vh * scale];
  return { elements, textCount, warnings, previewBounds, needsReview: review?.status === 'review' };
}
