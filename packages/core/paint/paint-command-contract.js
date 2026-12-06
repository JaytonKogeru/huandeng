// Shared data-only contract for the host and the pinned Klecks engine adapter.
// Coordinates are canvas pixels; layer IDs come from state and remain stable through reordering.
const number = (minimum, maximum) => ({ type: 'number', minimum, maximum });
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const text = (maxLength = 128, minLength = 1) => ({ type: 'string', minLength, maxLength });
const enumeration = (...values) => ({ enum: values });
const boolean = { type: 'boolean' };
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const array = (items, minItems, maxItems) => ({ type: 'array', items, minItems, maxItems });
const coordinate = number(-8192, 8192);
const unit = number(0, 1);
const rgb = object({ r: number(0, 255), g: number(0, 255), b: number(0, 255) });
const rgba = object({ ...rgb.properties, a: unit });
const vector = object({ x: coordinate, y: coordinate });
const rectangle = object({
  x: coordinate,
  y: coordinate,
  width: number(0.01, 8192),
  height: number(0.01, 8192),
});
const base64 = (bytes) => ({
  type: 'string',
  minLength: 4,
  maxLength: 4 * Math.ceil(bytes / 3),
  pattern: '^[A-Za-z0-9+/]+={0,2}$',
  contentEncoding: 'base64',
});
export const paintBrushes = [
  'penBrush',
  'blendBrush',
  'sketchyBrush',
  'pixelBrush',
  'chemyBrush',
  'smudgeBrush',
  'eraserBrush',
];
export const paintBlendModes = [
  'source-over',
  'darken',
  'multiply',
  'color-burn',
  'lighten',
  'screen',
  'color-dodge',
  'overlay',
  'soft-light',
  'hard-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
];
const mix = enumeration(...paintBlendModes);
const brushOptions = object(
  {
    sizePressure: boolean,
    opacityPressure: boolean,
    scatterPressure: boolean,
    lockAlpha: boolean,
    spacing: number(0.01, 100),
    scatter: number(0, 10),
    alpha: integer(0, 3),
    blending: unit,
    seed: integer(0, 2147483647),
    scale: number(0.01, 100),
    tip: enumeration('square', 'round'),
    isEraser: boolean,
    transparentBackground: boolean,
    mode: enumeration('fill', 'stroke'),
    distort: number(0, 1),
    xSymmetry: boolean,
    ySymmetry: boolean,
    gradient: boolean,
    pattern: object({
      width: integer(1, 8),
      height: integer(1, 8),
      data: array(enumeration(0, 1), 1, 64),
    }),
  },
  [],
);
const shape = object(
  {
    type: enumeration('rect', 'ellipse', 'line'),
    x1: coordinate,
    y1: coordinate,
    x2: coordinate,
    y2: coordinate,
    angleRad: number(-100, 100),
    isOutwards: boolean,
    opacity: unit,
    isEraser: boolean,
    fillRgb: rgb,
    strokeRgb: rgb,
    lineWidth: number(0.01, 2048),
    isAngleSnap: boolean,
    isFixedRatio: boolean,
    doLockAlpha: boolean,
  },
  ['type', 'x1', 'y1', 'x2', 'y2'],
);
const gradient = object({
  type: enumeration('linear', 'linear-mirror', 'radial'),
  color1: rgb,
  isReversed: boolean,
  opacity: unit,
  doLockAlpha: boolean,
  doSnap: boolean,
  x1: coordinate,
  y1: coordinate,
  x2: coordinate,
  y2: coordinate,
  angleRad: number(-100, 100),
  isEraser: boolean,
});
const textInput = object(
  {
    text: text(40000, 1),
    x: coordinate,
    y: coordinate,
    angleRad: number(-100, 100),
    size: number(1, 2048),
    align: enumeration('left', 'center', 'right'),
    isBold: boolean,
    isItalic: boolean,
    font: text(200),
    letterSpacing: number(-100, 100),
    lineHeight: number(0.1, 10),
    fill: object({ color: rgba }),
    stroke: object({ color: rgba, lineWidth: number(0.01, 512) }),
  },
  ['text', 'x', 'y', 'angleRad', 'size', 'align', 'isBold', 'isItalic', 'font'],
);
const curve = array(array(unit, 2, 2), 2, 64);
export const paintFilterSchemas = {
  brightnessContrast: object({ brightness: number(-1, 1), contrast: number(-1, 1) }),
  curves: object({ curves: object({ r: curve, g: curve, b: curve }) }),
  distort: object({
    stepSize: number(0.01, 2048),
    distortType: enumeration(0, 1, 2),
    scale: vector,
    strength: vector,
    phase: vector,
    offset: vector,
  }),
  flip: object({ horizontal: boolean, vertical: boolean, flipCanvas: boolean }),
  hueSaturation: object({ hue: number(-1, 1), saturation: number(-1, 1) }),
  invert: { type: 'null' },
  perspective: object({ before: array(coordinate, 8, 8), after: array(coordinate, 8, 8) }),
  tiltShift: object({ a: vector, b: vector, blur: number(0, 200), gradient: number(0.01, 8192) }),
  toAlpha: object({
    sourceId: enumeration('luminance', 'inverted-luminance'),
    selectedRgbaObj: { anyOf: [rgba, { type: 'null' }] },
  }),
  transform: object({
    bounds: rectangle,
    transform: object({ ...rectangle.properties, angleDeg: number(-36000, 36000) }),
    isPixelated: boolean,
    doClone: boolean,
    isTransparentBg: boolean,
  }),
  blur: object({ radius: number(0, 200) }),
  unsharpMask: object({ radius: number(0, 200), strength: number(0, 10) }),
  grid: object({
    x: number(1, 8192),
    y: number(1, 8192),
    thickness: number(0.1, 512),
    color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
    opacity: unit,
  }),
  noise: object({
    seed: integer(0, 2147483647),
    presetIndex: integer(0, 7),
    scale: number(0.01, 1000),
    opacity: unit,
    isReversed: boolean,
    channels: enumeration('rgb', 'alpha'),
    mixModeStr: mix,
    colA: rgb,
    colB: rgb,
  }),
  pattern: object({
    x: coordinate,
    y: coordinate,
    width: integer(1, 2048),
    height: integer(1, 2048),
    blend: unit,
    offsetX: coordinate,
    offsetY: coordinate,
  }),
  vanishPoint: object({
    x: coordinate,
    y: coordinate,
    lines: integer(1, 1000),
    thickness: number(0.1, 512),
    color: rgb,
    opacity: unit,
  }),
};
const bodySchemas = {
  state: object({}),
  stroke: object(
    {
      layerId: text(),
      brush: enumeration(...paintBrushes),
      color: rgb,
      size: number(0.1, 2048),
      opacity: unit,
      points: array(array(number(-8192, 8192), 2, 3), 1, 4096),
      options: brushOptions,
    },
    ['layerId', 'brush', 'color', 'size', 'opacity', 'points'],
  ),
  'brush.set': object(
    {
      brush: enumeration(...paintBrushes),
      color: rgb,
      size: number(0.1, 2048),
      opacity: unit,
      options: brushOptions,
    },
    ['brush', 'color', 'size', 'opacity'],
  ),
  'layer.add': object(
    {
      afterLayerId: text(),
      name: text(),
      opacity: unit,
      visible: boolean,
      clipping: boolean,
      blend: mix,
    },
    [],
  ),
  'layer.select': object({ layerId: text() }),
  'layer.remove': object({ layerId: text() }),
  'layer.duplicate': object({ layerId: text() }),
  'layer.rename': object({ layerId: text(), name: text() }),
  'layer.move': object({ layerId: text(), toIndex: integer(0, 15) }),
  'layer.opacity': object({ layerId: text(), opacity: unit }),
  'layer.visibility': object({ layerId: text(), visible: boolean }),
  'layer.clipping': object({ layerId: text(), clipping: boolean }),
  'layer.blend': object({ layerId: text(), blend: mix }),
  'layer.merge': object({ layerId: text(), blend: mix }, ['layerId']),
  'layer.merge-all': object({}),
  'layer.clear': object({ layerId: text(), useAlphaLock: boolean, onlySelection: boolean }, [
    'layerId',
  ]),
  fill: object({ layerId: text(), color: rgb, onlySelection: boolean, lockAlpha: boolean }, [
    'layerId',
    'color',
  ]),
  flood: object({
    layerId: text(),
    x: coordinate,
    y: coordinate,
    color: { anyOf: [rgb, { type: 'null' }] },
    opacity: unit,
    tolerance: integer(0, 255),
    sample: enumeration('above', 'current', 'all'),
    grow: integer(0, 64),
    contiguous: boolean,
  }),
  shape: object({ layerId: text(), shape }),
  gradient: object({ layerId: text(), gradient }),
  text: object({ layerId: text(), text: textInput }),
  'selection.set': object({
    polygons: array(array(array(array(coordinate, 2, 2), 4, 1024), 1, 16), 1, 16),
  }),
  'selection.clear': object({}),
  'selection.commit': object({}),
  'selection.discard': object({}),
  'tool.set': object({
    tool: enumeration(
      'hand',
      'brush',
      'select',
      'eyedropper',
      'paintBucket',
      'gradient',
      'text',
      'shape',
      'rotate',
      'zoom',
    ),
  }),
  'color.read': object({ x: coordinate, y: coordinate }),
  'image.import': object(
    {
      base64: base64(8 * 1024 * 1024),
      mimeType: enumeration('image/png', 'image/jpeg'),
      name: text(),
      x: coordinate,
      y: coordinate,
      width: number(1, 2048),
      height: number(1, 2048),
      afterLayerId: text(),
    },
    ['base64', 'mimeType', 'name'],
  ),
  'import.psd': object({ base64: base64(16 * 1024 * 1024), discard: boolean }, ['base64']),
  undo: object({}),
  redo: object({}),
  save: object({}),
  export: object({ format: enumeration('png', 'psd'), layerId: text(), selectionOnly: boolean }, [
    'format',
  ]),
  close: object({ discard: boolean }, []),
  'reference.set': object({ visible: boolean }),
  'view.set': object(
    {
      scale: number(0.01, 128),
      angleDeg: number(-36000, 36000),
      x: coordinate,
      y: coordinate,
      mirrored: boolean,
    },
    [],
  ),
};
const readOnly = new Set(['state', 'export', 'color.read']);
export const paintCommandSchemas = Object.fromEntries(
  Object.entries(bodySchemas).map(([op, schema]) => [
    op,
    object(
      {
        op: { const: op },
        expectedPaintRevision: text(160),
        ...schema.properties,
      },
      ['op', ...(readOnly.has(op) ? [] : ['expectedPaintRevision']), ...schema.required],
    ),
  ]),
);
paintCommandSchemas.filter = {
  oneOf: Object.entries(paintFilterSchemas).map(([filter, input]) =>
    object({
      op: { const: 'filter' },
      expectedPaintRevision: text(160),
      layerId: text(),
      filter: { const: filter },
      input,
    }),
  ),
};
export const paintCommandSchema = { oneOf: Object.values(paintCommandSchemas) };

function fail(path, message) {
  throw Object.assign(new Error(`${path}: ${message}`), { code: 'INVALID_REQUEST' });
}
function check(schema, value, path = 'command', depth = 0) {
  if (depth > 24) fail(path, 'nested too deeply');
  if (schema.anyOf || schema.oneOf) {
    for (const candidate of schema.anyOf ?? schema.oneOf) {
      try {
        check(candidate, value, path, depth + 1);
        return;
      } catch {}
    }
    fail(path, 'does not match a supported variant');
  }
  if ('const' in schema && value !== schema.const) fail(path, `expected ${schema.const}`);
  if (schema.enum && !schema.enum.includes(value)) fail(path, 'unsupported value');
  if (schema.type === 'null' && value !== null) fail(path, 'expected null');
  if (schema.type === 'boolean' && typeof value !== 'boolean') fail(path, 'expected boolean');
  if (schema.type === 'number' || schema.type === 'integer') {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      (schema.type === 'integer' && !Number.isInteger(value)) ||
      value < schema.minimum ||
      value > schema.maximum
    )
      fail(path, `expected ${schema.type} in [${schema.minimum}, ${schema.maximum}]`);
  }
  if (schema.type === 'string') {
    if (
      typeof value !== 'string' ||
      value.length < (schema.minLength ?? 0) ||
      value.length > (schema.maxLength ?? Infinity) ||
      value.includes('\0') ||
      (schema.pattern && !new RegExp(schema.pattern).test(value))
    )
      fail(path, 'invalid text');
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value) || value.length < schema.minItems || value.length > schema.maxItems)
      fail(path, 'invalid list length');
    value.forEach((child, i) => {
      check(schema.items, child, `${path}[${i}]`, depth + 1);
    });
  }
  if (schema.type === 'object') {
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      Object.getPrototypeOf(value) !== Object.prototype
    )
      fail(path, 'expected a plain object');
    for (const key of Object.keys(value)) {
      if (
        !Object.hasOwn(schema.properties, key) ||
        ['__proto__', 'constructor', 'prototype'].includes(key)
      )
        fail(path, `unsupported field ${key}`);
      check(schema.properties[key], value[key], `${path}.${key}`, depth + 1);
    }
    for (const key of schema.required ?? [])
      if (!Object.hasOwn(value, key)) fail(path, `missing ${key}`);
  }
}

export function validatePaintCommand(value) {
  const schema =
    value && typeof value === 'object' && Object.hasOwn(paintCommandSchemas, value.op)
      ? paintCommandSchemas[value.op]
      : undefined;
  if (!schema) fail('command.op', 'unsupported Paint operation');
  check(schema, value);
  if (value.base64 !== undefined) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const padding = value.base64.endsWith('==') ? 2 : value.base64.endsWith('=') ? 1 : 0;
    const last = alphabet.indexOf(value.base64[value.base64.length - padding - 1]);
    if (value.base64.length % 4 || (padding === 2 && last % 16) || (padding === 1 && last % 4))
      fail('command.base64', 'expected canonical base64');
  }
  if (value.op === 'stroke')
    for (const point of value.points)
      if (point.length === 3 && (point[2] < 0 || point[2] > 1))
        fail('command.points', 'pressure must be 0–1');
  if (
    value.options?.pattern &&
    value.options.pattern.data.length !== value.options.pattern.width * value.options.pattern.height
  )
    fail('command.options.pattern', 'pixel count must match dimensions');
  if (
    value.op === 'shape' &&
    (value.shape.type === 'line'
      ? !value.shape.strokeRgb || !value.shape.lineWidth
      : !value.shape.fillRgb && !value.shape.strokeRgb)
  )
    fail('command.shape', 'supply a visible fill or stroke');
  if (value.op === 'text' && !value.text.fill && !value.text.stroke)
    fail('command.text', 'supply a fill or stroke');
  if (value.op === 'selection.set') {
    let points = 0;
    for (const polygon of value.polygons)
      for (const ring of polygon) {
        points += ring.length;
        if (ring[0][0] !== ring.at(-1)[0] || ring[0][1] !== ring.at(-1)[1])
          fail('command.polygons', 'rings must be closed');
      }
    if (points > 8192) fail('command.polygons', 'selection exceeds the 8192-point budget');
  }
  if (value.op === 'filter' && value.filter === 'curves')
    for (const curve of Object.values(value.input.curves))
      for (let i = 1; i < curve.length; i++)
        if (curve[i][0] <= curve[i - 1][0])
          fail('command.input.curves', 'x coordinates must strictly increase');
  return value;
}
