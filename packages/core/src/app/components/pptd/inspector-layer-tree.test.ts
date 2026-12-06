import { expect, it } from 'vitest';
import type { PptdElement } from '../../../pptd/types';
import { visibleLayerRows } from './inspector-layer-tree';

const object = (elementId: string): PptdElement => ({
  elementId,
  elementType: 'shape',
  bounds: [0, 0, 10, 10],
});
const group = (elementId: string, children: string[]): PptdElement => ({
  elementId,
  elementType: 'group',
  children,
  bounds: [0, 0, 10, 10],
});
const elements = [
  object('a'),
  object('b'),
  object('upper'),
  object('c'),
  group('inside', ['c', 'b']),
  group('outer', ['a', 'inside']),
];

it('sorts collapsed groups by occupied paint order, not late wrapper storage', () => {
  expect(visibleLayerRows(elements, new Set()).map((row) => row.element.elementId)).toEqual([
    'upper',
    'outer',
  ]);
});

it('reveals nested children in their scoped front-first order without editing the data', () => {
  const before = structuredClone(elements);
  const expanded = visibleLayerRows(elements, new Set(['outer', 'inside']));
  expect(
    expanded.map(({ element, depth, parentId, expandable }) => [
      element.elementId,
      depth,
      parentId,
      expandable,
    ]),
  ).toEqual([
    ['upper', 0, undefined, false],
    ['outer', 0, undefined, true],
    ['inside', 1, 'outer', true],
    ['c', 2, 'inside', false],
    ['b', 2, 'inside', false],
    ['a', 1, 'outer', false],
  ]);
  expect(elements).toEqual(before);
});

it('retains membership for interleaved and unordered children', () => {
  expect(
    visibleLayerRows(elements, new Set(['inside', 'outer']))
      .filter((row) => row.depth === 0)
      .map((row) => row.element.elementId),
  ).toEqual(['upper', 'outer']);
  expect(
    visibleLayerRows(elements, new Set(['inside'])).map((row) => row.element.elementId),
  ).toEqual(['upper', 'outer']);
});
