import { describe, expect, it } from 'vitest';
import { paintCommandSchemas, validatePaintCommand } from './paint-commands';

const revision = 'paint:fixture:1';
describe('Paint data command boundary', () => {
  it('requires an observed revision for every mutation and keeps state/export observational', () => {
    expect(validatePaintCommand({ op: 'state' })).toEqual({ op: 'state' });
    expect(validatePaintCommand({ op: 'export', format: 'png' })).toMatchObject({ op: 'export' });
    for (const op of ['undo', 'redo', 'save', 'close', 'layer.add', 'selection.clear']) {
      expect(() => validatePaintCommand({ op })).toThrow('expected');
      expect(validatePaintCommand({ op, expectedPaintRevision: revision }).op).toBe(op);
    }
  });
  it('rejects eval, arbitrary method invocation and unknown fields', () => {
    for (const value of [
      { op: 'eval', code: 'window.close()' },
      { op: 'state', script: 'anything' },
      { op: 'save', expectedPaintRevision: revision, method: 'constructor' },
      JSON.parse('{"op":"state","__proto__":{"polluted":true}}'),
    ])
      expect(() => validatePaintCommand(value)).toThrow();
    expect(() =>
      validatePaintCommand(Object.assign(Object.create({ inherited: true }), { op: 'state' })),
    ).toThrow('plain object');
  });
  it('validates actual filter inputs and only exposes the embedded filter set', () => {
    expect(
      validatePaintCommand({
        op: 'filter',
        expectedPaintRevision: revision,
        layerId: 'layer',
        filter: 'invert',
        input: null,
      }),
    ).toMatchObject({ filter: 'invert' });
    for (const input of [
      { brightness: Number.NaN, contrast: 0 },
      { brightness: 0, contrast: 2 },
      { brightness: 0, contrast: 0, command: 'run' },
    ]) {
      expect(() =>
        validatePaintCommand({
          op: 'filter',
          expectedPaintRevision: revision,
          layerId: 'layer',
          filter: 'brightnessContrast',
          input,
        }),
      ).toThrow();
    }
    expect(() =>
      validatePaintCommand({
        op: 'filter',
        expectedPaintRevision: revision,
        layerId: 'layer',
        filter: 'resize',
        input: { width: 8000, height: 8000 },
      }),
    ).toThrow();
  });
  it('rejects pressure outside the brush engine range before any stroke starts', () => {
    const stroke = {
      op: 'stroke',
      expectedPaintRevision: revision,
      layerId: 'layer',
      brush: 'penBrush',
      color: { r: 255, g: 0, b: 0 },
      size: 5,
      opacity: 1,
    };
    expect(() =>
      validatePaintCommand({
        ...stroke,
        points: [
          [0, 0, 2],
          [4, 4],
        ],
      }),
    ).toThrow('pressure');
    expect(() => validatePaintCommand({ ...stroke, points: [[0, Infinity]] })).toThrow();
    expect(
      validatePaintCommand({
        ...stroke,
        points: [
          [0, 0, 0.5],
          [4, 4, 1],
        ],
      }),
    ).toMatchObject({ op: 'stroke' });
  });
  it('checks pixel pattern dimensions and closed selection rings', () => {
    const brush = {
      op: 'brush.set',
      expectedPaintRevision: revision,
      brush: 'pixelBrush',
      color: { r: 0, g: 0, b: 0 },
      size: 5,
      opacity: 1,
    };
    expect(() =>
      validatePaintCommand({ ...brush, options: { pattern: { width: 4, height: 4, data: [1] } } }),
    ).toThrow('pixel count');
    expect(() =>
      validatePaintCommand({
        op: 'selection.set',
        expectedPaintRevision: revision,
        polygons: [
          [
            [
              [0, 0],
              [10, 0],
              [10, 10],
              [0, 10],
            ],
          ],
        ],
      }),
    ).toThrow('closed');
    expect(
      validatePaintCommand({
        op: 'selection.set',
        expectedPaintRevision: revision,
        polygons: [
          [
            [
              [0, 0],
              [10, 0],
              [10, 10],
              [0, 0],
            ],
          ],
        ],
      }),
    ).toMatchObject({ op: 'selection.set' });
  });
  it('rejects invalid base64 and unsorted color curves', () => {
    expect(() =>
      validatePaintCommand({
        op: 'import.psd',
        expectedPaintRevision: revision,
        base64: 'not an image',
      }),
    ).toThrow();
    const good = [
      [0, 0],
      [1, 1],
    ];
    expect(() =>
      validatePaintCommand({
        op: 'filter',
        expectedPaintRevision: revision,
        layerId: 'layer',
        filter: 'curves',
        input: {
          curves: {
            r: [
              [1, 1],
              [0, 0],
            ],
            g: good,
            b: good,
          },
        },
      }),
    ).toThrow('strictly increase');
  });
  it('publishes closed per-operation schemas for discovery', () => {
    expect(paintCommandSchemas.stroke).toMatchObject({
      type: 'object',
      additionalProperties: false,
    });
    expect(paintCommandSchemas.filter).toHaveProperty('oneOf');
    expect(Object.keys(paintCommandSchemas)).toContain('import.psd');
  });
  it('accepts ordinary large image payloads without recursive regular-expression matching', () => {
    const base64 = Buffer.alloc(1024 * 1024).toString('base64');
    expect(
      validatePaintCommand({
        op: 'image.import',
        expectedPaintRevision: revision,
        name: 'Image',
        mimeType: 'image/png',
        base64,
      }),
    ).toHaveProperty('base64', base64);
    expect(() =>
      validatePaintCommand({
        op: 'image.import',
        expectedPaintRevision: revision,
        name: 'Image',
        mimeType: 'image/png',
        base64: 'AB==',
      }),
    ).toThrow('canonical base64');
  });
});
