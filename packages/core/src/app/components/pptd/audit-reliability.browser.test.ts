import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { type Browser, chromium } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';

const coreRoot = fileURLToPath(new URL('../../../../', import.meta.url)).replace(/\\/g, '/');
const harness =
  "\nimport React,{useState} from 'react';\nimport {createRoot} from 'react-dom/client';\nimport {MarkupPanel} from '/src/app/components/pptd/markup-panel.tsx';\nimport {acknowledgeMarkupDraft} from '/src/app/lib/pptd-markup-draft.ts';\nimport {TabletCompanionDialog} from '/src/app/components/pptd/tablet-companion-dialog.tsx';\nimport {PaintWorkspace} from '/src/app/components/pptd/paint-workspace.tsx';\nimport {ExportDialog} from '/src/app/components/pptd/export-dialog.tsx';\nconst mode=new URLSearchParams(location.search).get('mode');\nconst rev='sha256:'+'a'.repeat(64);\nconst scope={deckId:'deck',pageId:'page',pageRevision:rev,renderRevision:rev};\nconst source={kind:'pptd',deckId:'deck',epoch:'epoch',sequence:0,entry:'deck.pptd',title:'Fixture',size:[960,540],manifest:{pages:[],size:[960,540]},manifestRevision:rev,metadataRevision:rev,metadata:{schemaVersion:1,deckId:'deck',entry:'deck.pptd',slides:{}},pages:[],writable:true,identityPersisted:true,diagnostics:[]};\nwindow.writes=[];\nlet statusCall=0;\nconst tablet={\n tabletCompanion:async(action)=>{\n  if(action==='status'){\n   if(mode==='tablet-slow'){window.polls=++statusCall;return new Promise(resolve=>window.releaseSlowPoll=()=>resolve({running:false,paired:0}));}\n   if(++statusCall===1)return {running:false,paired:0};\n   return new Promise(resolve=>window.releasePoll=()=>resolve({running:false,paired:0}));\n  }\n  return {running:true,paired:0,origin:'http://localhost:18000',mode:'local',pageId:'page',code:'123456',expiresAt:Date.now()+60000};\n }\n};\nfunction Fixture(){\n const [drafts,setDrafts]=useState({page:{id:'mark',points:[[0,0],[1,1]],note:'original',pageRevision:rev,renderRevision:rev}});\n const draft=drafts.page;\n window.drafts=drafts;\n if(mode==='markup')return <MarkupPanel marks={[]} scope={scope} note={draft?.note??''}\n  draft={draft?{strokes:1,full:false,stale:false,attachable:false}:undefined} busy={false}\n  onNote={note=>setDrafts(current=>({...current,page:{...current.page,note}}))}\n  onSave={async()=>{const sent=draft;window.writes.push(sent);await new Promise(resolve=>window.finishSave=resolve);\n    setDrafts(current=>acknowledgeMarkupDraft(current,'page',sent));}}\n  onCancel={()=>{}} onClose={()=>window.markupClosed=true} onSelect={()=>{}} onAttach={()=>{}} onResolve={()=>{}} onRemove={()=>{}}/>;\n if(mode==='tablet'||mode==='tablet-slow')return <TabletCompanionDialog open onOpenChange={()=>{}} backend={tablet} scope={scope}/>;\n if(mode==='paint')return <PaintWorkspace session={{...scope,reference:new ArrayBuffer(0),size:[960,540],artwork:null}}\n  onClose={()=>{}} onSave={async(session,target,png,psd,id)=>{\n   window.writes.push({id,target,bytes:[...new Uint8Array(psd)]});\n   if(window.writes.length===1)throw Error('Simulated lost response');\n   return {pageRevision:'sha256:'+'b'.repeat(64),elementId:'paint-'+id};\n  }}/>;\n return <ExportDialog open onOpenChange={()=>{}} backend={{startProjectArchive:async()=>{\n  window.writes.push('zip');return {id:'archive',state:'completed'};\n }}}\n  snapshot={undefined} projectSnapshot={source} blocked={true} archiveBlocked={false}\n  beforeExport={async format=>{window.prepared=format;return {hasTracks:false}}}\n  onReport={()=>{}} onBusyChange={()=>{}}/>;\n}\ncreateRoot(document.querySelector('#app')).render(<Fixture/>);\n";

let server: ViteDevServer;
let browser: Browser;
let base: string;
beforeAll(async () => {
  server = await createServer({
    root: coreRoot,
    configFile: false,
    cacheDir: coreRoot + '.verification/vite-audit-ui',
    optimizeDeps: {
      entries: [],
      noDiscovery: true,
      include: [
        'react',
        'react-dom/client',
        'react/jsx-dev-runtime',
        '@base-ui/react/button',
        '@base-ui/react/dialog',
        '@base-ui/react/toolbar',
        'class-variance-authority',
        'clsx',
        'lucide-react',
        'tailwind-merge',
      ],
    },
    resolve: { alias: { '@': coreRoot + 'src/app' }, dedupe: ['react', 'react-dom'] },
    server: {
      host: '127.0.0.1',
      port: 0,
      fs: {
        allow: [resolve(coreRoot, '../..'), realpathSync(resolve(coreRoot, '../../node_modules'))],
      },
    },
    plugins: [
      tailwindcss(),
      {
        name: 'audit-ui-test',
        resolveId: (id) => (id === '/audit-ui.jsx' ? coreRoot + 'audit-ui.jsx' : null),
        load: (id) => (id === coreRoot + 'audit-ui.jsx' ? harness : null),
        configureServer(vite) {
          vite.middlewares.use((req, res, next) => {
            if (req.url === '/paint/') {
              res.setHeader('Content-Type', 'text/html');
              res.end(
                '<!doctype html><script>window.saved=[];window.addEventListener("message",e=>{if(e.data.type==="huandeng-paint:open")window.opened=true;if(e.data.type==="huandeng-paint:saved")window.saved.push(e.data)});window.save=(id,n)=>parent.postMessage({type:"huandeng-paint:save",id,png:new Uint8Array([n]).buffer,psd:new Uint8Array([n,1]).buffer},location.origin);setTimeout(()=>parent.postMessage({type:"huandeng-paint:ready"},location.origin),50);</script>',
              );
              return;
            }
            if (req.url?.split('?')[0] !== '/') return next();
            res.setHeader('Content-Type', 'text/html');
            res.end(
              '<!doctype html><html lang="en"><head><link rel="stylesheet" href="/src/app/styles.css"></head><body><div id="app" style="width:960px;height:700px"></div><script type="module" src="/@vite/client"></script><script type="module" src="/audit-ui.jsx"></script></body></html>',
            );
          });
        },
      },
    ],
  });
  await server.listen();
  base = server.resolvedUrls?.local[0] ?? '';
  browser = await chromium.launch({ headless: true });
}, 30000);
afterAll(async () => {
  await browser?.close();
  await server?.close();
});

it('keeps the newer Markup note after the saved generation completes', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (error) => console.error('Audit fixture:', error.message));
  try {
    await page.goto(base + '?mode=markup');
    await page.getByRole('textbox').fill('sent note');
    await page.getByRole('button', { name: /Save markup|保存批注/ }).click();
    await page.waitForFunction('window.writes.length===1');
    await page.getByRole('textbox').fill('newer note while pending');
    await page.evaluate('window.finishSave()');
    await expect
      .poll(() => page.getByRole('textbox').inputValue())
      .toBe('newer note while pending');
    expect(await page.evaluate('window.writes[0].note')).toBe('sent note');
  } finally {
    await page.close();
  }
}, 30000);

it('does not let a stale Tablet poll erase the invitation created by Start', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (error) => console.error('Audit fixture:', error.message));
  try {
    await page.goto(base + '?mode=tablet');
    await page.waitForFunction('typeof window.releasePoll==="function"');
    await page.getByRole('button', { name: /Start tablet pairing|开始平板配对/ }).click();
    await expect.poll(() => page.getByRole('textbox').inputValue()).toBe('123456');
    await page.evaluate('window.releasePoll()');
    await expect.poll(() => page.getByRole('textbox').inputValue()).toBe('123456');
  } finally {
    await page.close();
  }
}, 30000);

it('replays the same Paint request target and payload after an ambiguous failure', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (error) => console.error('Audit fixture:', error.message));
  try {
    await page.goto(base + '?mode=paint');
    await expect
      .poll(async () =>
        page
          .frames()
          .find((frame) => frame.url().endsWith('/paint/'))
          ?.url(),
      )
      .toBeTruthy();
    const frame = page.frames().find((frame) => frame.url().endsWith('/paint/'));
    if (!frame) throw Error('Paint frame unavailable');
    await frame.waitForFunction('window.opened === true');
    const id = '00000000-0000-4000-8000-000000000001';
    await frame.evaluate(
      ([request, value]) =>
        (window as unknown as { save: (id: string, n: number) => void }).save(
          String(request),
          Number(value),
        ),
      [id, 1],
    );
    await expect.poll(() => page.evaluate('window.writes.length')).toBe(1);
    await frame.waitForFunction('window.saved.length===1');
    await frame.evaluate(
      ([request, value]) =>
        (window as unknown as { save: (id: string, n: number) => void }).save(
          String(request),
          Number(value),
        ),
      [id, 99],
    );
    await frame.waitForFunction('window.saved.length===2');
    const writes = await page.evaluate<unknown[]>('window.writes');
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
    expect(await frame.evaluate('window.saved[1]')).toMatchObject({ id, ok: true });
  } finally {
    await page.close();
  }
}, 30000);

it('exports a whole Project ZIP when its selected sequence is unavailable', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', (error) => console.error('Audit fixture:', error.message));
  try {
    await page.goto(base + '?mode=export');
    await page.locator('select').first().selectOption('zip');
    await page.getByRole('button', { name: /Start export|开始导出/ }).click();
    await expect.poll(() => page.evaluate('window.writes')).toEqual(['zip']);
    expect(await page.evaluate('window.prepared')).toBe('zip');
  } finally {
    await page.close();
  }
}, 30000);

it('accepts a slow Tablet status response without overlapping polls', async () => {
  const page = await browser.newPage();
  try {
    await page.clock.install();
    await page.goto(base + '?mode=tablet-slow');
    await page.waitForFunction('typeof window.releaseSlowPoll==="function"');
    await page.clock.runFor(4500);
    expect(await page.evaluate('window.polls')).toBe(1);
    await page.evaluate('window.releaseSlowPoll()');
    await expect
      .poll(() => page.getByRole('button', { name: /Start tablet pairing|开始平板配对/ }).count())
      .toBe(1);
  } finally {
    await page.close();
  }
}, 30000);

it('closes Markup from its note field without discarding the note', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(base + '?mode=markup');
    await page.getByRole('textbox').fill('retained after Escape');
    await page.getByRole('textbox').press('Escape');
    expect(await page.evaluate('window.markupClosed')).toBe(true);
    expect(await page.evaluate('window.drafts.page.note')).toBe('retained after Escape');
  } finally {
    await page.close();
  }
}, 30000);
