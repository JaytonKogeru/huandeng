import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { CutDraft } from '../../lib/pptd-cut-draft';

type Harness = Window & {
  writes: CutDraft[];
  cutState: { refreshing: boolean };
  finishWrite: () => void;
  finishRefresh: () => void;
  saveResult?: boolean | 'pending';
};

const coreRoot = fileURLToPath(new URL('../../../../', import.meta.url)).replace(/\\/g, '/');
const harnessId = '/cut-reliability-harness.js';
const harness = `
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CutDesk, TrackRecovery } from '/src/app/components/pptd/cut-desk.tsx';
import { CutAxis } from '/src/app/components/pptd/cut-axis.tsx';
import { PptdEditorCanvas } from '/src/app/components/pptd/editor-canvas.tsx';

const mode = new URLSearchParams(location.search).get('mode');
const pages = Array.from({length: mode === 'stress' ? 2000 : 4}, (_, i) => ({
  pageId: 'page-' + i, occurrenceId: 'occurrence-' + i,
  path: 'pages/' + i + '.page', shortCode: 'P' + i, state: 'active',
  pageRevision: 'page-revision', renderRevision: 'render-revision',
  metadata: {}, data: {elements: [], notes: ''}
}));
const groups = Array.from({length: mode === 'stress' ? 40 : 1}, (_, i) => ({
  id: 'track-' + i, title: 'Track ' + i,
  scope: mode === 'stress' ? {kind: 'pages', occurrenceIds: ['occurrence-0']} : {kind: 'all'},
  layers: [{id:'layer',element:{elementId:'layer',elementType:'shape',shapeName:'rect',bounds:[0.3,0.3,0.1,0.1],fill:{type:'solid',color:'#397bb7'}}}]
}));
const initialSheet = {schemaVersion:1,sequenceId:'talk',groups};
const snapshot = {
  kind:'pptd', deckId:'test-deck', entry:'deck.pptd',title:'Cut fixture',presentationId:'talk',
  size:[960,540], manifest:{pages:pages.map(p=>p.path),size:[960,540]},
  manifestRevision:'manifest',metadataRevision:'metadata-0',pages,
  metadata:{schemaVersion:1,deckId:'test-deck',entry:'deck.pptd',slides:{},cutSheets:[initialSheet]},
  writable:true,identityPersisted:true,epoch:'epoch',sequence:0,diagnostics:[]
};
window.writes = [];
function Fixture() {
  const [source,setSource] = useState(snapshot);
  const [sheet,setSheet] = useState(initialSheet);
  const [draft,setDraft] = useState(null);
  const [refreshing,setRefreshing] = useState(false);
  const navigation = useRef(null);
  const save = useRef(null);
  useEffect(() => {
    const keydown = event => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      window.saveResult = 'pending';
      void save.current?.().then(result => { window.saveResult = result; });
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);
  const viewport = useRef(null);
  const saving = useRef(false);
  window.cutState = {sheet,draft,refreshing};
  window.undoSpan = () => {
    setSheet(initialSheet);
    setSource(previous=>({...previous,metadataRevision:'undone',metadata:{...previous.metadata,cutSheets:[initialSheet]}}));
  };
  if(mode === 'stress') return <div style={{height:700}}><CutAxis viewport={viewport}
    pages={pages} previews={new Map()} size={[960,540]} theme={{}} groups={groups} group={groups[0]}
    occurrence="occurrence-0" active="occurrence-0" positions={new Map(pages.map((p,i)=>[p.occurrenceId,i]))}
    busy={false} readonly={false} saving={saving} onAdd={()=>{}} onSave={async()=>true}
    onTrack={()=>{}} onSelect={()=>{}} onNavigate={()=>false} registerButton={()=>{}} /></div>;
  if(mode === 'recovery') return <TrackRecovery draft={{requestId:'recover',next:initialSheet,base:initialSheet}}
    reason="Presentation unavailable" canRetry={false} canDiscard={true} storageWarning={true}
    onRetry={async()=>{throw Error('Unavailable sequence must not retry')}}
    onDiscard={()=>document.body.dataset.discarded='yes'} />;
  return <CutDesk source={source} page={source.pages[1]} theme={{}} sheet={sheet} draft={draft}
    onDraft={setDraft} canRetryDraft={true} canDiscardDraft={true} storageWarning={false}
    backend={{}} readonly={false} externalBusy={false} refreshing={refreshing} navigateRef={navigation} saveRef={save}
    onSelect={()=>{}} onUndo={async()=>true}
    onSave={async(change)=>{
      window.writes.push(structuredClone(change));
      await new Promise(resolve=>{window.finishWrite=()=>{
        setSheet(change.next);setRefreshing(true);resolve();
        window.finishRefresh=()=>{
          setSource(previous=>({...previous,sequence:previous.sequence+1,metadataRevision:'metadata-'+window.writes.length,
            metadata:{...previous.metadata,cutSheets:[change.next]}}));
          setRefreshing(false);
        };
      }});
      return {noOp:false,operationId:'operation-'+window.writes.length};
    }}/>
}
function CanvasFixture() {
  const [open, setOpen] = useState(true);
  const [selected, setSelected] = useState(['layer']);
  const [rootEscapes, setRootEscapes] = useState(0);
  useEffect(() => {
    const keydown = event => {
      if (event.defaultPrevented || event.key !== 'Escape') return;
      event.preventDefault();
      setRootEscapes(value => value + 1);
      setOpen(false);
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);
  const draft = [[[0.1,0.1],[0.2,0.2],[0.3,0.1]]];
  return <div>
    <output data-canvas-state data-open={open} data-selected={selected.join(',')} data-root-escapes={rootEscapes}
      data-retained-points={draft[0].length} />
    <div style={{width:900,height:600}}>
    <PptdEditorCanvas page={{...pages[0],data:{...pages[0].data,elements:[groups[0].layers[0].element]}}} size={[960,540]}
      theme={{}} selectedIds={selected} onSelect={setSelected} onPatch={()=>{}} onBegin={()=>{}}
      onEnd={()=>{}} onCancel={()=>{}} onFlush={()=>{}} onComposition={()=>{}}
      markup={open ? {marks:[],draft,armed:new URLSearchParams(location.search).get('armed') !== 'off',onDraw:()=>{}} : undefined} />
    </div>
  </div>;
}
createRoot(document.querySelector('#app')).render(mode === 'canvas' ? <CanvasFixture/> : <Fixture/>);
`;

let server: ViteDevServer;
let browser: Browser;
beforeAll(async () => {
  server = await createServer({
    root: coreRoot,
    cacheDir: `${coreRoot}.verification/vite-cut-reliability`,
    configFile: false,
    optimizeDeps: {
      entries: [],
      noDiscovery: true,
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-dev-runtime',
        '@base-ui/react/button',
        '@base-ui/react/context-menu',
        '@base-ui/react/dialog',
        '@base-ui/react/toolbar',
        '@fortawesome/free-brands-svg-icons',
        '@fortawesome/free-regular-svg-icons',
        '@fortawesome/free-solid-svg-icons',
        'class-variance-authority',
        'clsx',
        'katex',
        'lucide-react',
        'perfect-freehand',
        'tailwind-merge',
      ],
    },
    resolve: { alias: { '@': `${coreRoot}src/app` }, dedupe: ['react', 'react-dom'] },
    server: {
      host: '127.0.0.1',
      port: 0,
      fs: {
        allow: [resolve(coreRoot, '../..'), realpathSync(resolve(coreRoot, '../../node_modules'))],
      },
    },
    plugins: [
      {
        name: 'cut-reliability-test',
        resolveId: (id) => (id === harnessId ? `${coreRoot}cut-reliability-harness.jsx` : null),
        load: (id) => (id === `${coreRoot}cut-reliability-harness.jsx` ? harness : null),
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.url?.split('?')[0] !== '/') return next();
            res.setHeader('Content-Type', 'text/html');
            res.end(`<!doctype html><html><head><style>
            html {font-size:16px} body {margin:0} #app {width:900px;height:740px}
            [data-hd-cut-desk] {height:700px;display:flex;flex-direction:column}
            [data-hd-cut-desk] > div {display:flex;min-height:0}
            [data-hd-cut-preview] {position:relative;flex:1;height:260px;min-width:0}
            [data-hd-cut-inspector] {width:240px;height:400px;overflow:auto}
            [data-hd-cut-scroll] {overflow:auto;width:900px}
            [data-hd-cut-scroll] > div {display:grid}
            [data-hd-cut-row] {position:relative;grid-column:1/-1;display:grid;grid-template-columns:subgrid}
            [data-hd-cut-cell] {height:28px;position:relative}
            [data-hd-cut-cell]>button {position:absolute;inset:0}
            [data-hd-cut-trim] {position:relative;width:12px;height:24px;z-index:2}
            [data-hd-cut-track] {position:sticky;left:0;z-index:3}
            [data-hd-cut-resize] {height:10px;margin:0}
            [data-hd-cut-move] {position:absolute}
            svg {width:14px;height:14px} input,select {min-width:50px;max-width:180px}
          </style></head><body><div id="app"></div><script type="module" src="${harnessId}"></script></body></html>`);
          });
        },
      },
    ],
  });
  await server.listen();
  await server.transformRequest(harnessId);
  browser = await chromium.launch({ headless: true, executablePath: process.env.HUANDENG_BROWSER });
}, 60_000);
afterAll(async () => {
  await browser?.close();
  await server?.close();
});

it('stages endpoints without empty writes and applies the first style to the selected span', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(server.resolvedUrls?.local[0] ?? '');
    await page.locator('[data-hd-cut-track]').click();
    await page.locator('[data-hd-cut-edit-scope="span"]').click();
    await page
      .getByRole('combobox', { name: 'Adjustment first page' })
      .selectOption('occurrence-0');
    await page.getByRole('combobox', { name: 'Adjustment last page' }).selectOption('occurrence-3');
    expect(await page.evaluate(() => (window as unknown as Harness).writes.length)).toBe(0);
    const left = page.locator('[data-hd-cut-geometry="x"]');
    await left.fill('70');
    await left.press('Tab');
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Harness).writes.length))
      .toBe(1);
    expect(
      await page.evaluate(() =>
        (window as unknown as Harness).writes[0].next.groups[0].spans?.map((s) => ({
          from: s.from,
          to: s.to,
          x: s.layers.layer.bounds?.x,
        })),
      ),
    ).toEqual([{ from: 'occurrence-0', to: 'occurrence-3', x: 0.7 }]);
    await page.evaluate(() => (window as unknown as Harness).finishWrite());
    await page.evaluate(() => (window as unknown as Harness).finishRefresh());
    await expect.poll(() => left.inputValue()).toBe('70');
  } finally {
    await page.close();
  }
}, 45_000);

it('retains focused trim handles and repeated keys while the accepted sequence is refreshing', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(server.resolvedUrls?.local[0] ?? '');
    await page.locator('[data-hd-cut-track]').click();
    const start = page.locator('[data-hd-cut-trim="start"]');
    await start.focus();
    await start.press('ArrowRight');
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Harness).writes.length))
      .toBe(1);
    await start.press('ArrowRight');
    await start.press('ArrowRight');
    await page.evaluate(() => (window as unknown as Harness).finishWrite());
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Harness).cutState.refreshing))
      .toBe(true);
    expect(await start.evaluate((node) => node === document.activeElement)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as Harness).writes.length)).toBe(1);
    await page.evaluate(() => (window as unknown as Harness).finishRefresh());
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Harness).writes.length))
      .toBe(2);
    expect(
      await page.evaluate(() => (window as unknown as Harness).writes[1].next.groups[0].scope),
    ).toEqual({
      kind: 'range',
      from: 'occurrence-3',
      to: 'occurrence-3',
    });
    expect(await start.evaluate((node) => node === document.activeElement)).toBe(true);
  } finally {
    await page.close();
  }
}, 45_000);

it('bounds track cells for 2000 occurrences and 40 tracks while retaining keyboard destinations', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${server.resolvedUrls?.local[0]}?mode=stress`);
    await expect.poll(() => page.locator('[data-hd-cut-row]').count(), { timeout: 15000 }).toBe(40);
    expect(await page.locator('[data-hd-cut-cell]').count()).toBeLessThan(600);
    const first = page
      .locator('[data-hd-cut-row]')
      .first()
      .locator('[data-hd-cut-cell="occurrence-0"] button');
    await first.focus();
    await first.press('End');
    const last = page
      .locator('[data-hd-cut-row]')
      .first()
      .locator('[data-hd-cut-cell="occurrence-1999"] button');
    await expect.poll(() => last.evaluate((node) => node === document.activeElement)).toBe(true);
    expect(await page.locator('[data-hd-cut-cell]').count()).toBeLessThan(600);
    expect(await page.locator('[data-hd-cut-occurrence]').count()).toBe(2000);
  } finally {
    await page.close();
  }
}, 45_000);

it('keeps draft copy and explicit discard available without a sequence', async () => {
  const page = await browser.newPage();
  try {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async () => {
            throw Error('denied');
          },
        },
      }),
    );
    await page.goto(`${server.resolvedUrls?.local[0]}?mode=recovery`);
    expect(await page.locator('[data-hd-cut-retry]').isDisabled()).toBe(true);
    await page.locator('[data-hd-cut-copy]').click();
    expect(await page.getByRole('textbox', { name: 'Copy draft' }).inputValue()).toContain(
      'recover',
    );
    await page.locator('[data-hd-cut-discard]').click();
    expect(await page.locator('body').getAttribute('data-discarded')).toBeNull();
    await page.locator('[data-hd-cut-confirm-discard]').click();
    expect(await page.locator('body').getAttribute('data-discarded')).toBe('yes');
  } finally {
    await page.close();
  }
}, 45_000);

it('cancels trim previews and restores the track area on Escape, blur and lost capture', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(server.resolvedUrls?.local[0] ?? '');
    await page.locator('[data-hd-cut-track]').click();
    const start = page.locator('[data-hd-cut-trim="start"]');
    const first = page.locator('[data-hd-cut-cell="occurrence-0"]');
    for (const signal of ['Escape', 'blur', 'capture']) {
      const bounds = await start.boundingBox();
      if (!bounds) throw Error('Missing trim bounds');
      await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await page.mouse.down();
      await page.mouse.move(bounds.x + 190, bounds.y + bounds.height / 2);
      await expect.poll(() => first.getAttribute('data-hd-cut-active')).toBe('false');
      if (signal === 'Escape') await page.keyboard.press('Escape');
      else if (signal === 'blur')
        await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      else await start.evaluate((node) => node.releasePointerCapture(1));
      await page.mouse.up();
      await expect.poll(() => first.getAttribute('data-hd-cut-active')).toBe('true');
      expect(await page.evaluate(() => (window as unknown as Harness).writes.length)).toBe(0);
    }
    const resize = page.locator('[data-hd-cut-resize]');
    const initial = await resize.getAttribute('aria-valuenow');
    const bounds = await resize.boundingBox();
    if (!bounds) throw Error('Missing resize bounds');
    await page.mouse.move(bounds.x + 100, bounds.y + 4);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 100, bounds.y - 80);
    await expect.poll(() => resize.getAttribute('aria-valuenow')).not.toBe(initial);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await resize.getAttribute('aria-valuenow')).toBe(initial);
  } finally {
    await page.close();
  }
}, 45_000);

it('commits a focused Cut property through Ctrl+S and waits for its own writer receipt', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(server.resolvedUrls?.local[0] ?? '');
    await page.locator('[data-hd-cut-track]').click();
    const left = page.locator('[data-hd-cut-geometry="x"]');
    await left.fill('70');
    await left.press('Control+s');
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Harness).writes.length))
      .toBe(1);
    expect(await page.evaluate(() => (window as unknown as Harness).saveResult)).toBe('pending');
    expect(
      await page.evaluate(
        () => (window as unknown as Harness).writes[0].next.groups[0].layers[0].element.bounds[0],
      ),
    ).toBe(0.7);
    await page.evaluate(() => (window as unknown as Harness).finishWrite());
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Harness).saveResult))
      .toBe(true);
    expect(await page.evaluate(() => (window as unknown as Harness).writes.length)).toBe(1);
  } finally {
    await page.close();
  }
}, 45_000);

it.each(['on', 'off'])(
  'lets Escape reach Markup cancellation with drawing %s, then restores ordinary canvas Escape',
  async (armed) => {
    const page = await browser.newPage();
    try {
      await page.goto(`${server.resolvedUrls?.local[0] ?? ''}?mode=canvas&armed=${armed}`);
      const canvas = page.locator('[data-hd-editor-canvas]');
      const state = page.locator('[data-canvas-state]');
      await canvas.focus();
      await expect.poll(() => state.getAttribute('data-open')).toBe('true');
      await canvas.press('Escape');
      await expect.poll(() => state.getAttribute('data-open')).toBe('false');
      expect(await state.getAttribute('data-root-escapes')).toBe('1');
      expect(await state.getAttribute('data-selected')).toBe('layer');
      expect(await state.getAttribute('data-retained-points')).toBe('3');
      expect(await page.locator('[data-hd-markup-overlay]').count()).toBe(0);
      await canvas.press('Escape');
      await expect.poll(() => state.getAttribute('data-selected')).toBe('');
      expect(await state.getAttribute('data-root-escapes')).toBe('1');
    } finally {
      await page.close();
    }
  },
  45_000,
);

it('does not resurrect staged span endpoints after save and external Undo', async () => {
  const page = await browser.newPage();
  page.on('pageerror', (error) => console.error('Cut fixture:', error.message));
  try {
    await page.goto(server.resolvedUrls?.local[0] ?? '');
    await page.locator('[data-hd-cut-track]').click();
    await page.locator('[data-hd-cut-edit-scope="span"]').click();
    await page
      .getByRole('combobox', { name: 'Adjustment first page' })
      .selectOption('occurrence-0');
    await page.getByRole('combobox', { name: 'Adjustment last page' }).selectOption('occurrence-3');
    const left = page.locator('[data-hd-cut-geometry="x"]');
    await left.fill('70');
    await left.press('Tab');
    await page.waitForFunction('window.writes.length===1');
    await page.evaluate('window.finishWrite()');
    await page.evaluate('window.finishRefresh()');
    await page.evaluate('window.undoSpan()');
    await expect
      .poll(() => page.getByRole('combobox', { name: 'Adjustment first page' }).inputValue())
      .toBe('occurrence-1');
    await expect
      .poll(() => page.getByRole('combobox', { name: 'Adjustment last page' }).inputValue())
      .toBe('occurrence-1');
    await left.fill('65');
    await left.press('Tab');
    await page.waitForFunction('window.writes.length===2');
    expect(
      await page.evaluate('window.writes[1].next.groups[0].spans.map(s=>[s.from,s.to])'),
    ).toEqual([['occurrence-1', 'occurrence-1']]);
  } finally {
    await page.close();
  }
}, 45000);
