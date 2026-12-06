const path = require('node:path');

const keys = {
  state: [],
  home: [],
  'close-window': [],
  minimize: [],
  restore: [],
  'identify-folder': [],
  open: ['entryPath', 'readOnly'],
  create: ['directory', 'title', 'template'],
  'close-project': ['projectId'],
  'activate-project': ['projectId'],
  'move-project': ['projectId', 'beforeId'],
  bounds: ['bounds'],
  maximize: ['enabled'],
  fullscreen: ['enabled'],
  zoom: ['zoom'],
  reveal: ['path'],
};
function boundedText(value, name, max = 4096) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0'))
    throw new Error(`Invalid ${name}.`);
}
function validateNativeControl(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !Object.hasOwn(keys, value.action)
  )
    throw new Error('Unsupported native Editor action.');
  const allowed = new Set(['action', ...keys[value.action]]);
  for (const key of Object.keys(value))
    if (!allowed.has(key)) throw new Error(`Unsupported native action field: ${key}.`);
  const action = value.action;
  if (action === 'open') {
    boundedText(value.entryPath, 'Project entry path');
    if (!path.isAbsolute(value.entryPath)) throw new Error('Project entry path must be absolute.');
    if (value.readOnly !== undefined && typeof value.readOnly !== 'boolean')
      throw new Error('Invalid readOnly.');
  }
  if (action === 'create') {
    boundedText(value.directory, 'parent directory');
    boundedText(value.title, 'Project title', 100);
    if (!path.isAbsolute(value.directory)) throw new Error('Parent directory must be absolute.');
    if (value.template !== undefined && !['blank', 'guide'].includes(value.template))
      throw new Error('Invalid Project template.');
  }
  if (['close-project', 'activate-project', 'move-project'].includes(action))
    boundedText(value.projectId, 'Project identity', 256);
  if (action === 'move-project' && value.beforeId !== null)
    boundedText(value.beforeId, 'destination Project identity', 256);
  if (['maximize', 'fullscreen'].includes(action) && typeof value.enabled !== 'boolean')
    throw new Error('enabled must be boolean.');
  if (
    action === 'zoom' &&
    (typeof value.zoom !== 'number' ||
      !Number.isFinite(value.zoom) ||
      value.zoom < -3 ||
      value.zoom > 4)
  )
    throw new Error('Interface zoom must be between -3 and 4.');
  if (action === 'reveal' && value.path !== undefined) boundedText(value.path, 'relative path');
  if (action === 'bounds') {
    const bounds = value.bounds;
    if (!bounds || typeof bounds !== 'object' || Array.isArray(bounds))
      throw new Error('Invalid window bounds.');
    for (const key of Object.keys(bounds))
      if (!['x', 'y', 'width', 'height'].includes(key))
        throw new Error('Invalid window bounds field.');
    for (const key of ['width', 'height'])
      if (
        !Number.isSafeInteger(bounds[key]) ||
        bounds[key] < (key === 'width' ? 1040 : 680) ||
        bounds[key] > 16384
      )
        throw new Error('Window dimensions exceed supported bounds.');
    for (const key of ['x', 'y'])
      if (
        bounds[key] !== undefined &&
        (!Number.isSafeInteger(bounds[key]) || Math.abs(bounds[key]) > 100000)
      )
        throw new Error('Invalid window position.');
  }
  return structuredClone(value);
}

function createNativeControl(handlers) {
  return async function execute(value, sender) {
    const command = validateNativeControl(value);
    const handler = handlers[command.action];
    if (typeof handler !== 'function') throw new Error('Native action is unavailable.');
    return handler(command, sender);
  };
}
module.exports = { validateNativeControl, createNativeControl };
