import { describe, expect, it } from 'vitest';
import { byteRange } from './byte-range';

describe('bounded media byte ranges', () => {
  it('resolves closed, open and suffix ranges within the asset', () => {
    expect(byteRange(undefined, 20)).toBeNull();
    expect(byteRange('bytes=5-9', 20)).toEqual({ start: 5, end: 9 });
    expect(byteRange('bytes=5-', 20)).toEqual({ start: 5, end: 19 });
    expect(byteRange('bytes=-4', 20)).toEqual({ start: 16, end: 19 });
    expect(byteRange('bytes=5-200', 20)).toEqual({ start: 5, end: 19 });
    expect(byteRange('bytes=-40', 20)).toEqual({ start: 0, end: 19 });
  });
  it.each([
    'bytes=20-',
    'bytes=-0',
    'bytes=4-3',
    'bytes=-',
    'bytes=0-1,4-5',
    'bytes=9007199254740993-',
    'items=1-2',
  ])('rejects unsatisfiable or unsupported range %s', (header) => {
    expect(() => byteRange(header, 20)).toThrow(RangeError);
  });
});
