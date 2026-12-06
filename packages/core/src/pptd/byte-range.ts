export function byteRange(
  header: string | undefined,
  length: number,
): { start: number; end: number } | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2]) || !length)
    throw new RangeError('Unsatisfiable byte range.');
  const first = match[1] ? Number(match[1]) : null;
  const last = match[2] ? Number(match[2]) : null;
  if (
    (first !== null && !Number.isSafeInteger(first)) ||
    (last !== null && !Number.isSafeInteger(last))
  )
    throw new RangeError('Unsatisfiable byte range.');
  if (first === null) {
    if (!last) throw new RangeError('Unsatisfiable byte range.');
    return { start: Math.max(0, length - last), end: length - 1 };
  }
  if (first >= length || (last !== null && last < first))
    throw new RangeError('Unsatisfiable byte range.');
  return { start: first, end: Math.min(last ?? length - 1, length - 1) };
}
