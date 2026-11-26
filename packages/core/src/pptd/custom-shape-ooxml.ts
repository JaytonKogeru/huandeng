/** Convert the bounded normalized path subset used by editable local figures. */
export function customShapeGeometry(path: unknown, viewBox: unknown): string {
  if (
    typeof path !== 'string' ||
    path.length > 3000000 ||
    !Array.isArray(viewBox) ||
    viewBox.length !== 2 ||
    !viewBox.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 100000)
  )
    throw new Error('Unsupported editable path.');
  const tokens = path.trim().split(/\s+/);
  if (tokens.length > 500000) throw new Error('Editable path is too complex.');
  const units = 100000;
  const tags: Record<string, [string, number]> = {
    M: ['moveTo', 1],
    L: ['lnTo', 1],
    Q: ['quadBezTo', 2],
    C: ['cubicBezTo', 3],
  };
  let i = 0,
    active = false;
  const out: string[] = [];
  while (i < tokens.length) {
    const op = tokens[i++];
    if (op === 'Z' && active) {
      out.push('<a:close/>');
      active = false;
      continue;
    }
    const entry = Object.hasOwn(tags, op) ? tags[op] : undefined;
    if (!entry || (op !== 'M' && !active)) throw new Error('Unsupported editable path command.');
    const [tag, n] = entry;
    const points: string[] = [];
    for (let p = 0; p < n; p++) {
      const x = Number(tokens[i++]) / viewBox[0],
        y = Number(tokens[i++]) / viewBox[1];
      if (![x, y].every((v) => Number.isFinite(v) && Math.abs(v) < 1000))
        throw new Error('Invalid editable path point.');
      points.push('<a:pt x="' + Math.round(x * units) + '" y="' + Math.round(y * units) + '"/>');
    }
    out.push('<a:' + tag + '>' + points.join('') + '</a:' + tag + '>');
    active = true;
  }
  return (
    '<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/>' +
    '<a:rect l="l" t="t" r="r" b="b"/><a:pathLst><a:path w="100000" h="100000">' +
    out.join('') +
    '</a:path></a:pathLst></a:custGeom>'
  );
}
