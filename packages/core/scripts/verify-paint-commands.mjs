import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright';

const paintRoot = path.resolve(process.argv[2] ?? 'packages/core/dist/editor/paint');
const output = path.resolve(process.argv[3] ?? '.verification/paint-commands-result.json');
const records = [];
const pageErrors = [];
const successfulOperations = new Set();
const mime = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.html': 'text/html',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/') {
      res.setHeader('content-type', 'text/html');
      res.end(`<!doctype html><html><body><iframe id="paint" src="/paint/" style="width:1000px;height:700px"></iframe><script>
      const frame=document.getElementById('paint');let counter=0;const pending=new Map();let saveMode='success';let lastSave;
      window.addEventListener('message',event=>{if(event.source!==frame.contentWindow||event.origin!==location.origin)return;
        const m=event.data;if(m.type==='huandeng-paint:ready')frame.contentWindow.postMessage({type:'huandeng-paint:open',width:128,height:128},location.origin);
        if(m.type==='huandeng-paint:save'){lastSave=m;if(saveMode==='success')frame.contentWindow.postMessage({type:'huandeng-paint:saved',id:m.id,ok:true},location.origin);}
        if(m.type==='huandeng-paint:command-result'){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Object.assign(new Error(m.error),{code:m.code})):p.resolve(m.result);}}
      });
      window.paintCommand=command=>new Promise((resolve,reject)=>{const id='test-'+(++counter);pending.set(id,{resolve,reject});frame.contentWindow.postMessage({type:'huandeng-paint:command',id,command},location.origin)});
      window.paintSaveMode=value=>saveMode=value;window.paintLastSave=()=>lastSave;
      </script></body></html>`);
      return;
    }
    if (!url.pathname.startsWith('/paint/')) {
      res.writeHead(404).end();
      return;
    }
    const relative = decodeURIComponent(url.pathname.slice('/paint/'.length)) || 'index.html';
    const file = path.resolve(paintRoot, relative);
    if (!file.startsWith(paintRoot + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    res.setHeader('content-type', mime[path.extname(file)] ?? 'application/octet-stream');
    res.end(await fs.readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
page.on('pageerror', (error) => pageErrors.push(error.message));
const call = async (command) => {
  const result = await page.evaluate((command) => window.paintCommand(command), command);
  successfulOperations.add(command.op);
  return result;
};
let state;
const mutate = async (command) => {
  const result = await call({ ...command, expectedPaintRevision: state.paintRevision });
  state = result;
  return result;
};
const check = async (name, fn) => {
  await fn();
  records.push({ name, passed: true });
};
try {
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(
    async () => {
      try {
        return !!(await window.paintCommand({ op: 'state' })).paintRevision;
      } catch {
        return false;
      }
    },
    { timeout: 20000 },
  );
  state = await call({ op: 'state' });
  const discoveredOperations = Object.keys(state.commandSchemas).sort();
  const initialLayer = state.activeLayerId;
  await check('actual pinned engine initializes with closed command discovery', async () => {
    assert.equal(state.width, 128);
    assert.equal(state.layers.length, 1);
    assert.equal(state.dirty, false);
    assert.equal(Object.keys(state.commandSchemas.filter.oneOf).length, 16);
  });
  await check('rejected malformed and stale commands do not mutate history or pixels', async () => {
    const revision = state.paintRevision;
    for (const command of [
      { op: 'eval', code: 'alert(1)' },
      { op: 'layer.remove', layerId: initialLayer, expectedPaintRevision: revision },
      {
        op: 'fill',
        layerId: initialLayer,
        color: { r: 255, g: 0, b: 0 },
        expectedPaintRevision: 'stale',
      },
    ])
      await assert.rejects(call(command));
    state = await call({ op: 'state' });
    assert.equal(state.paintRevision, revision);
  });
  await check('fill changes actual pixels and undo/redo reproduces them', async () => {
    await mutate({ op: 'fill', layerId: initialLayer, color: { r: 255, g: 0, b: 0 } });
    assert.deepEqual((await call({ op: 'color.read', x: 64, y: 64 })).color, {
      r: 255,
      g: 0,
      b: 0,
    });
    const red = (await call({ op: 'export', format: 'png' })).base64;
    await mutate({ op: 'undo' });
    assert.notEqual((await call({ op: 'export', format: 'png' })).base64, red);
    await mutate({ op: 'redo' });
    assert.equal((await call({ op: 'export', format: 'png' })).base64, red);
  });
  let layer;
  await check(
    'layer identity survives rename, move, visibility, clipping and blend changes',
    async () => {
      await mutate({ op: 'layer.add', name: 'Agent layer', opacity: 0.5 });
      layer = state.activeLayerId;
      assert.equal(state.layers.find((l) => l.id === layer).opacity, 0.5);
      await mutate({ op: 'layer.rename', layerId: layer, name: 'Renamed' });
      await mutate({ op: 'layer.visibility', layerId: layer, visible: false });
      await mutate({ op: 'layer.clipping', layerId: layer, clipping: true });
      await mutate({ op: 'layer.blend', layerId: layer, blend: 'multiply' });
      await mutate({ op: 'layer.move', layerId: layer, toIndex: 0 });
      assert.deepEqual(
        state.layers.find((l) => l.id === layer),
        {
          id: layer,
          index: 0,
          name: 'Renamed',
          opacity: 0.5,
          visible: false,
          clipping: true,
          blend: 'multiply',
        },
      );
      await mutate({ op: 'layer.move', layerId: layer, toIndex: 1 });
      await mutate({ op: 'layer.visibility', layerId: layer, visible: true });
      await mutate({ op: 'layer.clipping', layerId: layer, clipping: false });
      await mutate({ op: 'layer.blend', layerId: layer, blend: 'source-over' });
      await mutate({ op: 'layer.opacity', layerId: layer, opacity: 1 });
    },
  );
  await check(
    'native layer duplication, merge, removal and merge-all preserve pixels and undo',
    async () => {
      await mutate({ op: 'layer.duplicate', layerId: layer });
      const duplicate = state.activeLayerId;
      assert.notEqual(duplicate, layer);
      assert.equal(state.layers.length, 3);
      await mutate({ op: 'fill', layerId: duplicate, color: { r: 10, g: 20, b: 30 } });
      const composite = (await call({ op: 'export', format: 'png' })).base64;
      await mutate({ op: 'layer.merge', layerId: duplicate, blend: 'source-over' });
      assert.equal(state.layers.length, 2);
      assert.equal((await call({ op: 'export', format: 'png' })).base64, composite);
      await mutate({ op: 'undo' });
      assert.ok(state.layers.some(({ id }) => id === duplicate));
      await mutate({ op: 'layer.remove', layerId: duplicate });
      assert.equal(state.layers.length, 2);
      await mutate({ op: 'undo' });
      assert.equal(state.layers.length, 3);
      await mutate({ op: 'layer.merge-all' });
      assert.equal(state.layers.length, 1);
      assert.equal((await call({ op: 'export', format: 'png' })).base64, composite);
      await mutate({ op: 'undo' });
      assert.equal(state.layers.length, 3);
      await mutate({ op: 'layer.remove', layerId: duplicate });
      await mutate({ op: 'layer.select', layerId: initialLayer });
      assert.equal(state.activeLayerId, initialLayer);
      await mutate({ op: 'layer.select', layerId: layer });
      assert.equal(state.activeLayerId, layer);
    },
  );
  await check(
    'brush configuration drives the native brush and advances its compare-and-swap token',
    async () => {
      const before = state.paintRevision;
      await mutate({
        op: 'brush.set',
        brush: 'penBrush',
        color: { r: 0, g: 0, b: 255 },
        size: 6,
        opacity: 1,
        options: { sizePressure: true, opacityPressure: true, lockAlpha: false },
      });
      assert.notEqual(state.paintRevision, before);
      assert.equal(state.tool, 'brush');
    },
  );
  for (const brush of [
    'penBrush',
    'blendBrush',
    'sketchyBrush',
    'pixelBrush',
    'chemyBrush',
    'smudgeBrush',
    'eraserBrush',
  ]) {
    await check(`native ${brush} stroke enters undo history`, async () => {
      const previous = state.paintRevision;
      await mutate({
        op: 'stroke',
        layerId: layer,
        brush,
        color: { r: 0, g: 0, b: 255 },
        size: 6,
        opacity: 1,
        points: [
          [10, 10, 0.5],
          [50, 60, 1],
          [90, 90, 0.5],
        ],
      });
      assert.notEqual(state.paintRevision, previous);
      assert.equal(state.canUndo, true);
    });
  }
  await check('unsupported brush option fails before changing drawing state', async () => {
    const before = await call({ op: 'export', format: 'png' });
    await assert.rejects(
      mutate({
        op: 'stroke',
        layerId: layer,
        brush: 'eraserBrush',
        color: { r: 0, g: 0, b: 0 },
        size: 5,
        opacity: 1,
        points: [
          [1, 1],
          [9, 9],
        ],
        options: { pattern: { width: 1, height: 1, data: [1] } },
      }),
    );
    assert.equal((await call({ op: 'export', format: 'png' })).base64, before.base64);
  });
  await check('selection limits fill to the specified polygon', async () => {
    await mutate({ op: 'layer.clear', layerId: layer });
    await mutate({
      op: 'selection.set',
      polygons: [
        [
          [
            [0, 0],
            [32, 0],
            [32, 32],
            [0, 32],
            [0, 0],
          ],
        ],
      ],
    });
    await mutate({
      op: 'fill',
      layerId: layer,
      color: { r: 0, g: 255, b: 0 },
      onlySelection: true,
    });
    assert.deepEqual((await call({ op: 'color.read', x: 16, y: 16 })).color, {
      r: 0,
      g: 255,
      b: 0,
    });
    assert.deepEqual((await call({ op: 'color.read', x: 100, y: 100 })).color, {
      r: 255,
      g: 0,
      b: 0,
    });
    await mutate({ op: 'selection.clear' });
    // With no temporary transform, both native controls are safe and idempotent.
    await mutate({ op: 'selection.commit' });
    assert.equal(state.pendingTransform, false);
    await mutate({ op: 'selection.discard' });
    assert.equal(state.pendingTransform, false);
  });
  await check('native shape, gradient, text and fill operations apply', async () => {
    await mutate({
      op: 'shape',
      layerId: layer,
      shape: { type: 'rect', x1: 40, y1: 40, x2: 80, y2: 80, fillRgb: { r: 0, g: 0, b: 255 } },
    });
    await mutate({
      op: 'gradient',
      layerId: layer,
      gradient: {
        type: 'linear',
        color1: { r: 0, g: 255, b: 0 },
        isReversed: false,
        opacity: 0.5,
        doLockAlpha: false,
        doSnap: false,
        x1: 0,
        y1: 0,
        x2: 128,
        y2: 128,
        angleRad: 0,
        isEraser: false,
      },
    });
    await mutate({
      op: 'text',
      layerId: layer,
      text: {
        text: 'HUANDENG',
        x: 8,
        y: 50,
        angleRad: 0,
        size: 14,
        align: 'left',
        isBold: false,
        isItalic: false,
        font: 'sans-serif',
        fill: { color: { r: 255, g: 255, b: 255, a: 1 } },
      },
    });
    await mutate({
      op: 'flood',
      layerId: layer,
      x: 127,
      y: 0,
      color: { r: 10, g: 20, b: 30 },
      opacity: 1,
      tolerance: 0,
      sample: 'current',
      grow: 0,
      contiguous: true,
    });
  });
  const point = { x: 32, y: 32 };
  const identity = [
    [0, 0],
    [1, 1],
  ];
  const inputs = {
    brightnessContrast: { brightness: 0.1, contrast: 0.1 },
    curves: { curves: { r: identity, g: identity, b: identity } },
    distort: {
      stepSize: 8,
      distortType: 0,
      scale: { x: 10, y: 10 },
      strength: { x: 1, y: 1 },
      phase: { x: 0, y: 0 },
      offset: { x: 0, y: 0 },
    },
    flip: { horizontal: true, vertical: false, flipCanvas: false },
    hueSaturation: { hue: 0.1, saturation: 0.1 },
    invert: null,
    perspective: {
      before: [0, 0, 128, 0, 128, 128, 0, 128],
      after: [0, 0, 128, 0, 120, 128, 8, 128],
    },
    tiltShift: { a: point, b: { x: 96, y: 96 }, blur: 2, gradient: 20 },
    toAlpha: { sourceId: 'luminance', selectedRgbaObj: null },
    transform: {
      bounds: { x: 0, y: 0, width: 128, height: 128 },
      transform: { x: 64, y: 64, width: 120, height: 120, angleDeg: 5 },
      isPixelated: false,
      doClone: false,
      isTransparentBg: true,
    },
    blur: { radius: 2 },
    unsharpMask: { radius: 2, strength: 0.5 },
    grid: { x: 16, y: 16, thickness: 1, color: '#ffffff', opacity: 0.5 },
    noise: {
      seed: 42,
      presetIndex: 0,
      scale: 1,
      opacity: 0.1,
      isReversed: false,
      channels: 'rgb',
      mixModeStr: 'source-over',
      colA: { r: 0, g: 0, b: 0 },
      colB: { r: 255, g: 255, b: 255 },
    },
    pattern: { x: 0, y: 0, width: 32, height: 32, blend: 0, offsetX: 0, offsetY: 0 },
    vanishPoint: {
      x: 64,
      y: 64,
      lines: 12,
      thickness: 1,
      color: { r: 255, g: 0, b: 0 },
      opacity: 0.5,
    },
  };
  for (const [filter, input] of Object.entries(inputs))
    await check(`native embedded ${filter} filter applies with undo`, async () => {
      const before = state.paintRevision;
      await mutate({ op: 'filter', layerId: layer, filter, input });
      assert.notEqual(state.paintRevision, before);
      await mutate({ op: 'undo' });
    });
  await check('PNG import and full PSD export/import retain editable layers', async () => {
    const png = await call({ op: 'export', format: 'png' });
    await mutate({
      op: 'image.import',
      base64: png.base64,
      mimeType: 'image/png',
      name: 'Imported bitmap',
      x: 0,
      y: 0,
      width: 128,
      height: 128,
    });
    assert.equal(state.layers.at(-1).name, 'Imported bitmap');
    const psd = await call({ op: 'export', format: 'psd' });
    assert.equal(Buffer.from(psd.base64, 'base64').toString('ascii', 0, 4), '8BPS');
    const count = state.layers.length;
    await assert.rejects(mutate({ op: 'import.psd', base64: psd.base64 }));
    await mutate({ op: 'import.psd', base64: psd.base64, discard: true });
    assert.equal(state.layers.length, count);
  });
  await check(
    'oversized image headers fail before decode and leave the painting unchanged',
    async () => {
      const before = state.paintRevision;
      const png = Buffer.from((await call({ op: 'export', format: 'png' })).base64, 'base64');
      png.writeUInt32BE(65535, 16);
      await assert.rejects(
        mutate({
          op: 'image.import',
          base64: png.toString('base64'),
          mimeType: 'image/png',
          name: 'Oversized',
        }),
        /pixel budget/,
      );
      const psd = Buffer.from((await call({ op: 'export', format: 'psd' })).base64, 'base64');
      psd.writeUInt32BE(65535, 18);
      await assert.rejects(
        mutate({ op: 'import.psd', base64: psd.toString('base64'), discard: true }),
        /matching this slide/,
      );
      state = await call({ op: 'state' });
      assert.equal(state.paintRevision, before);
    },
  );
  await check('tool and viewport commands change the actual engine state', async () => {
    await mutate({ op: 'tool.set', tool: 'hand' });
    assert.equal(state.tool, 'hand');
    await mutate({ op: 'view.set', scale: 2, angleDeg: 15, x: 10, y: 12, mirrored: true });
    assert.equal(state.view.scale, 2);
    assert.equal(state.view.isMirrored, true);
    await mutate({ op: 'reference.set', visible: false });
    await mutate({ op: 'tool.set', tool: 'brush' });
    assert.equal(state.tool, 'brush');
  });
  await check(
    'save acknowledges exact bytes before clearing dirty; close refuses retained drafts',
    async () => {
      await assert.rejects(mutate({ op: 'close' }));
      await mutate({ op: 'save' });
      assert.equal(state.dirty, false);
      assert.ok(await page.evaluate(() => window.paintLastSave().psd.byteLength));
      await mutate({ op: 'layer.rename', layerId: state.activeLayerId, name: 'After save' });
      assert.equal(state.dirty, true);
      await assert.rejects(mutate({ op: 'close' }));
      await mutate({ op: 'close', discard: true });
      assert.equal(state.closed, true);
    },
  );
  assert.deepEqual(pageErrors, []);
  assert.deepEqual([...successfulOperations].sort(), discoveredOperations);
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(
    output,
    JSON.stringify(
      {
        passed: records.length,
        failed: 0,
        engine: 'Klecks b86ba7d',
        paintRoot,
        records,
        pageErrors,
        successfulOperations: [...successfulOperations].sort(),
        operationCount: successfulOperations.size,
      },
      null,
      2,
    ) + '\n',
  );
  console.log(JSON.stringify({ passed: records.length, failed: 0, output }));
} catch (error) {
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(
    output,
    JSON.stringify(
      {
        passed: records.length,
        failed: 1,
        records,
        pageErrors,
        error: String(error.stack ?? error),
        successfulOperations: [...successfulOperations].sort(),
      },
      null,
      2,
    ) + '\n',
  );
  throw error;
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
