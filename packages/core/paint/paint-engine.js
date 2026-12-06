import {
  paintCommandSchemas,
  paintFilterSchemas,
  validatePaintCommand,
} from './paint-command-contract.js';

const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
const brushSetters = {
  sizePressure: ['sizePressure', 'setSizePressure'],
  opacityPressure: ['opacityPressure', 'setOpacityPressure'],
  scatterPressure: ['scatterPressure'],
  lockAlpha: ['setLockAlpha'],
  spacing: ['setSpacing'],
  scatter: ['setScatter'],
  alpha: ['setAlpha'],
  blending: ['setBlending'],
  seed: ['setSeed'],
  scale: ['setScale'],
  tip: ['setTip'],
  isEraser: ['setIsEraser'],
  transparentBackground: ['setTransparentBG'],
  mode: ['setMode'],
  distort: ['setDistort'],
  xSymmetry: ['setXSymmetry'],
  ySymmetry: ['setYSymmetry'],
  gradient: ['setGradient'],
  pattern: ['setPattern'],
};
const fromBase64 = (value) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
function imageDimensions(bytes, mimeType) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let width, height;
  if (mimeType === 'image/png') {
    if (
      bytes.length < 33 ||
      view.getUint32(0) !== 0x89504e47 ||
      view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(8) !== 13 ||
      view.getUint32(12) !== 0x49484452
    )
      fail('INVALID_REQUEST', 'Expected a PNG with an IHDR header.');
    width = view.getUint32(16);
    height = view.getUint32(20);
  } else {
    if (bytes.length < 4 || view.getUint16(0) !== 0xffd8)
      fail('INVALID_REQUEST', 'Expected a JPEG.');
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset++] !== 255) fail('INVALID_REQUEST', 'Invalid JPEG marker.');
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.length) break;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length)
        fail('INVALID_REQUEST', 'Incomplete JPEG segment.');
      if (
        [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(
          marker,
        )
      ) {
        if (length < 8) fail('INVALID_REQUEST', 'Invalid JPEG dimensions.');
        height = view.getUint16(offset + 3);
        width = view.getUint16(offset + 5);
        break;
      }
      offset += length;
    }
  }
  if (!width || !height || width > 8192 || height > 8192 || width * height > 16_777_216)
    fail('INVALID_REQUEST', 'Imported image dimensions exceed the pixel budget.');
  return { width, height };
}
const toBase64 = (bytes) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x6000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x6000));
  return btoa(text);
};

/** Adapts the same KlCanvas, brush instances, filters and history used by the human UI. */
export function createPaintEngine(driver) {
  const canvas = driver.canvas;
  const session = crypto.randomUUID();
  let generation = 0;
  let busy = false;
  const tokens = new WeakMap();
  let nextToken = 0;
  const tokenId = (token) => {
    if (!token) return 0;
    if (!tokens.has(token)) tokens.set(token, ++nextToken);
    return tokens.get(token);
  };
  // Read actual history identities synchronously. History notifications may be queued.
  const revision = () =>
    `paint:${session}:${tokenId(driver.history.getCurrentPaintStateToken())}:${tokenId(driver.tempHistory.getEntries().at(-1))}:${driver.tempHistory.getIsActive() ? 1 : 0}:${generation}`;
  const indexOf = (id) => {
    const index = canvas.getLayers().findIndex((layer) => layer.id === id);
    if (index < 0) fail('TARGET_NOT_FOUND', 'Paint layer no longer exists. Read state again.');
    return index;
  };
  const read = () => ({
    paintRevision: revision(),
    width: canvas.getWidth(),
    height: canvas.getHeight(),
    dirty: driver.isDirty(),
    busy: busy || driver.isBusy(),
    pendingTransform: driver.tempHistory.getIsActive(),
    activeLayerId: canvas.getLayer(driver.activeLayer()).id,
    layers: canvas
      .getLayers()
      .map(({ id, index, name, opacity, isVisible, hasClipping, mixModeStr }) => ({
        id,
        index,
        name,
        opacity,
        visible: isVisible,
        clipping: hasClipping,
        blend: mixModeStr,
      })),
    selection: canvas.getSelection() ?? null,
    canUndo: driver.history.canUndo(),
    canRedo: driver.history.canRedo(),
    filters: Object.keys(paintFilterSchemas),
    view: driver.view(),
    tool: driver.tool(),
  });
  function brush(command) {
    const ui = driver.brushes[command.brush];
    if (!ui) fail('UNSUPPORTED_OPERATION', 'This brush is unavailable.');
    const brush = ui.getBrush();
    const setters = Object.entries(command.options ?? {}).map(([name, value]) => {
      const setter = brushSetters[name].find((method) => typeof brush[method] === 'function');
      if (!setter) fail('INVALID_REQUEST', `Brush ${command.brush} does not support ${name}.`);
      return [setter, value];
    });
    return () => {
      driver.selectBrush(command.brush);
      ui.setColor(command.color);
      ui.setSize(command.size);
      ui.setOpacity(command.opacity);
      for (const [setter, value] of setters) brush[setter](value);
      return ui;
    };
  }
  const ensureCurrent = (command) => {
    if (command.expectedPaintRevision !== revision())
      fail('REVISION_CONFLICT', 'The painting changed. Read state before issuing another command.');
  };
  async function execute(raw) {
    const command = validatePaintCommand(raw);
    if (command.op === 'state') return { ...read(), commandSchemas: paintCommandSchemas };
    const handlesTransform = ['undo', 'redo', 'selection.commit', 'selection.discard'].includes(
      command.op,
    );
    if (busy || driver.isDrawing() || (driver.tempHistory.getIsActive() && !handlesTransform))
      fail('BUSY', 'Finish the current Paint gesture, transform or command first.');
    const observational = command.op === 'export' || command.op === 'color.read';
    if (!observational) ensureCurrent(command);
    const index = command.layerId === undefined ? undefined : indexOf(command.layerId);
    const applyBrush =
      command.op === 'stroke' || command.op === 'brush.set' ? brush(command) : undefined;
    if (command.op === 'stroke' && command.points.length * command.size * command.size > 32_000_000)
      fail(
        'INVALID_REQUEST',
        'Stroke work exceeds one command budget; split it into shorter strokes.',
      );
    if (
      ['layer.add', 'layer.duplicate', 'image.import'].includes(command.op) &&
      canvas.isLayerLimitReached()
    )
      fail('INVALID_REQUEST', 'This painting already has 16 layers.');
    if (command.op === 'layer.remove' && canvas.getLayerCount() === 1)
      fail('INVALID_REQUEST', 'A painting must retain one layer.');
    if (command.op === 'layer.move' && command.toIndex >= canvas.getLayerCount())
      fail('INVALID_REQUEST', 'Target layer index is outside this painting.');
    if (command.op === 'layer.merge' && index === 0)
      fail('INVALID_REQUEST', 'The bottom layer has no lower layer to merge into.');
    if (
      command.op === 'filter' &&
      (!driver.filters[command.filter]?.inEmbed || !driver.filters[command.filter]?.apply)
    )
      fail('UNSUPPORTED_OPERATION', 'The requested Paint filter is unavailable.');
    if (command.op === 'import.psd' && driver.isDirty() && command.discard !== true)
      fail(
        'UNSAVED_CHANGES',
        'Set discard:true to explicitly replace the current unsaved painting, or save it first.',
      );
    busy = true;
    try {
      let extra;
      let selected = index ?? driver.activeLayer();
      switch (command.op) {
        case 'stroke': {
          driver.selectLayer(selected);
          const ui = applyBrush();
          const [first, ...rest] = command.points;
          ui.startLine(first[0], first[1], first[2] ?? 1);
          try {
            for (const p of rest) ui.goLine(p[0], p[1], p[2] ?? 1, false);
          } finally {
            ui.endLine();
          }
          break;
        }
        case 'brush.set':
          applyBrush();
          generation++;
          break;
        case 'layer.add': {
          const after =
            command.afterLayerId === undefined ? undefined : indexOf(command.afterLayerId);
          selected = canvas.addLayer(after, {
            name: command.name,
            opacity: command.opacity ?? 1,
            isVisible: command.visible ?? true,
            hasClipping: command.clipping ?? false,
            mixModeStr: command.blend ?? 'source-over',
            image: () => {},
          });
          if (selected === false) fail('INVALID_REQUEST', 'Could not add another layer.');
          // Upstream addLayer initializes alpha to one regardless of the supplied layer data.
          if (command.opacity !== undefined) canvas.setOpacity(selected, command.opacity);
          break;
        }
        case 'layer.select':
          driver.history.push({ activeLayerId: command.layerId });
          break;
        case 'layer.remove':
          selected = canvas.removeLayer(index);
          break;
        case 'layer.duplicate':
          selected = canvas.duplicateLayer(index);
          break;
        case 'layer.rename':
          canvas.renameLayer(index, command.name);
          break;
        case 'layer.move':
          canvas.moveLayer(index, command.toIndex - index);
          selected = command.toIndex;
          break;
        case 'layer.opacity':
          canvas.setOpacity(index, command.opacity);
          break;
        case 'layer.visibility':
          canvas.setLayerIsVisible(index, command.visible);
          break;
        case 'layer.clipping':
          canvas.setLayerHasClipping(index, command.clipping);
          break;
        case 'layer.blend':
          canvas.setMixMode(index, command.blend);
          break;
        case 'layer.merge':
          selected = canvas.mergeLayer(index, command.blend);
          break;
        case 'layer.merge-all':
          selected = canvas.mergeAll();
          break;
        case 'layer.clear':
          canvas.eraseLayer({
            layerIndex: index,
            useAlphaLock: command.useAlphaLock ?? false,
            useSelection: command.onlySelection ?? false,
          });
          break;
        case 'fill':
          canvas.layerFill(
            index,
            command.color,
            command.lockAlpha ? 'source-atop' : undefined,
            command.onlySelection ?? false,
          );
          break;
        case 'flood':
          canvas.floodFill(
            index,
            command.x,
            command.y,
            command.color,
            command.opacity,
            command.tolerance,
            command.sample,
            command.grow,
            command.contiguous,
          );
          break;
        case 'shape':
          canvas.drawShape(index, command.shape);
          break;
        case 'gradient':
          canvas.drawGradient(index, command.gradient);
          break;
        case 'text':
          canvas.text(index, command.text);
          break;
        case 'selection.set':
          canvas.setSelection(command.polygons);
          break;
        case 'selection.clear':
          canvas.setSelection(undefined);
          break;
        case 'selection.commit':
          driver.commitTransform();
          break;
        case 'selection.discard':
          driver.discardTransform();
          break;
        case 'tool.set':
          driver.setTool(command.tool);
          generation++;
          break;
        case 'color.read':
          extra = { color: canvas.getColorAt(command.x, command.y) ?? null };
          break;
        case 'filter': {
          const result = driver.filters[command.filter].apply({
            layer: canvas.getLayer(index),
            klCanvas: canvas,
            klHistory: driver.history,
            input: command.input,
          });
          if (!result)
            fail(
              'OPERATION_FAILED',
              'Paint filter did not apply. The engine may not support the required graphics capability.',
            );
          break;
        }
        case 'image.import': {
          const after =
            command.afterLayerId === undefined ? undefined : indexOf(command.afterLayerId);
          const bytes = fromBase64(command.base64);
          imageDimensions(bytes, command.mimeType);
          const bitmap = await createImageBitmap(new Blob([bytes], { type: command.mimeType }));
          try {
            if (
              bitmap.width > 8192 ||
              bitmap.height > 8192 ||
              bitmap.width * bitmap.height > 16_777_216
            )
              fail('INVALID_REQUEST', 'Imported image dimensions exceed the pixel budget.');
            ensureCurrent(command);
            selected = canvas.addLayer(after, {
              name: command.name,
              opacity: 1,
              isVisible: true,
              hasClipping: false,
              mixModeStr: 'source-over',
              image: (ctx) =>
                ctx.drawImage(
                  bitmap,
                  command.x ?? 0,
                  command.y ?? 0,
                  command.width ?? bitmap.width,
                  command.height ?? bitmap.height,
                ),
            });
          } finally {
            bitmap.close();
          }
          break;
        }
        case 'import.psd': {
          const bytes = fromBase64(command.base64);
          const header = new DataView(bytes.buffer);
          if (
            bytes.length < 40 ||
            header.getUint32(0) !== 0x38425053 ||
            header.getUint16(4) !== 1 ||
            ![3, 4].includes(header.getUint16(12)) ||
            header.getUint16(22) !== 8 ||
            header.getUint16(24) !== 3 ||
            header.getUint32(18) !== canvas.getWidth() ||
            header.getUint32(14) !== canvas.getHeight()
          )
            fail('INVALID_REQUEST', 'Choose an 8-bit RGB PSD matching this slide canvas.');
          const project = await driver.readPSD(bytes.buffer);
          if (
            !project ||
            project.width !== canvas.getWidth() ||
            project.height !== canvas.getHeight() ||
            !Array.isArray(project.layers) ||
            !project.layers.length ||
            project.layers.length > 16
          )
            fail('INVALID_REQUEST', 'PSD must match this slide canvas and contain 1–16 layers.');
          const layers = project.layers.map((layer) => {
            const image = document.createElement('canvas');
            image.width = project.width;
            image.height = project.height;
            const ctx = image.getContext('2d');
            if (layer.image instanceof HTMLCanvasElement || layer.image instanceof HTMLImageElement)
              ctx.drawImage(layer.image, 0, 0);
            else if (typeof layer.image?.fill === 'string') {
              ctx.fillStyle = layer.image.fill;
              ctx.fillRect(0, 0, image.width, image.height);
            } else fail('INVALID_REQUEST', 'PSD contains an unsupported layer image.');
            return { ...layer, id: crypto.randomUUID(), image };
          });
          ensureCurrent(command);
          selected = canvas.reset({
            projectId: project.projectId,
            width: project.width,
            height: project.height,
            layers,
          });
          break;
        }
        case 'undo':
          driver.undo();
          selected = driver.activeLayer();
          break;
        case 'redo':
          driver.redo();
          selected = driver.activeLayer();
          break;
        case 'save':
          await driver.save();
          break;
        case 'export': {
          if (command.format === 'psd' && (command.layerId !== undefined || command.selectionOnly))
            fail('INVALID_REQUEST', 'PSD export preserves the complete layered painting.');
          let blob;
          if (command.format === 'psd') blob = await driver.getPSD();
          else if (command.layerId !== undefined || command.selectionOnly) {
            const image =
              command.layerId === undefined
                ? canvas.getCanvas(1, command.selectionOnly)
                : driver.layerImage(index, command.selectionOnly);
            blob = await new Promise((resolve, reject) =>
              image.toBlob(
                (result) => (result ? resolve(result) : reject(new Error('PNG export failed'))),
                'image/png',
              ),
            );
          } else blob = await driver.getPNG();
          const limit = command.format === 'png' ? 8 * 1024 * 1024 : 16 * 1024 * 1024;
          if (blob.size > limit)
            fail('INVALID_REQUEST', 'Paint export exceeds the transfer byte limit.');
          extra = {
            mimeType: command.format === 'png' ? 'image/png' : 'image/vnd.adobe.photoshop',
            base64: toBase64(new Uint8Array(await blob.arrayBuffer())),
          };
          break;
        }
        case 'view.set':
          driver.setView(command);
          generation++;
          break;
        case 'reference.set':
          driver.setReference(command.visible);
          generation++;
          break;
        case 'close':
          if (driver.isDirty() && command.discard !== true)
            fail('UNSAVED_CHANGES', 'Save the painting or set discard:true before closing.');
          extra = { closed: true };
          break;
        default:
          fail('UNSUPPORTED_OPERATION', 'This Paint operation belongs to the host workspace.');
      }
      if (typeof selected === 'number' && selected >= 0 && selected < canvas.getLayerCount())
        driver.selectLayer(selected);
      driver.refresh();
      return { ...read(), busy: false, ...extra };
    } finally {
      busy = false;
    }
  }
  return { execute, read };
}
