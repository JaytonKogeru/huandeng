import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { chromium } from 'playwright';
import { expect, it } from 'vitest';
import { connectClient } from './client';
import { createPptdStaticServer } from './static-server';

it.runIf(process.env.HUANDENG_MARKUP_MCP === '1')(
  'returns the real current slide markup to an existing MCP agent without writing project media',
  async () => {
    const root = process.cwd();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hd-agent-markup-capture-'));
    const run = path.join(dir, 'run');
    const entry = path.join(dir, 'deck.pptd');
    const source = path.join(dir, 'pages/a.page');
    await fs.mkdir(path.dirname(source));
    const original = JSON.stringify({
      elements: [
        {
          elementId: 'visual-title',
          elementType: 'text',
          bounds: [90, 70, 390, 52],
          content: { text: 'Public synthetic target', fontSize: 34 },
        },
      ],
    });
    const sibling = path.join(dir, 'pages/b.page');
    await fs.writeFile(source, original);
    await fs.writeFile(
      sibling,
      JSON.stringify({
        elements: [
          {
            elementId: 'outside-id',
            elementType: 'text',
            bounds: [20, 20, 620, 60],
            content: { text: 'Sibling must not appear', fontSize: 40 },
          },
        ],
      }),
    );
    await fs.writeFile(
      entry,
      'title: Markup image fixture\nsize: [960,540]\npages: [pages/a.page,pages/b.page]\n',
    );
    process.env.HUANDENG_DECK = entry;
    process.env.HUANDENG_RUNTIME_DIR = run;
    process.env.HUANDENG_READ_ONLY = '0';
    const server = await createPptdStaticServer({
      clientRoot: path.join(root, 'packages/core/dist/editor'),
      port: 0,
    });
    try {
      const client = await connectClient({ entry, url: server.url });
      const snapshot = await client.session();
      const page = snapshot.pages[0];
      await client.apply({
        requestId: randomUUID(),
        deckId: snapshot.deckId,
        actor: 'markup-fixture',
        expected: {
          pages: { [page.pageId]: page.pageRevision },
          metadata: snapshot.metadataRevision,
        },
        operations: [
          {
            op: 'metadata.patch',
            pageId: page.pageId,
            set: {
              reviewAnnotations: [
                {
                  id: 'target-ink',
                  points: [
                    [0.29, 0.55],
                    [0.31, 0.45],
                    [0.41, 0.43],
                    [0.53, 0.46],
                    [0.55, 0.55],
                    [0.53, 0.65],
                    [0.4, 0.68],
                    [0.31, 0.64],
                    [0.29, 0.55],
                  ],
                  note: 'This information remains project data.',
                  pageRevision: page.pageRevision,
                  renderRevision: page.renderRevision,
                },
              ],
            },
          },
        ],
      });
      const stable = await client.session();
      const metadata = path.join(dir, '.huandeng/project.json');
      const before = await fs.readFile(metadata, 'utf8');
      const transport = spawn(
        process.execPath,
        [path.join(root, 'packages/core/dist/huandeng/bin.js'), '--entry', entry, 'mcp'],
        { stdio: ['pipe', 'pipe', 'pipe'] },
      );
      const reader = createInterface({ input: transport.stdout, crlfDelay: Infinity });
      let errors = '';
      transport.stderr.on('data', (chunk) => {
        errors += String(chunk);
      });
      try {
        function request(
          id: number,
          method: string,
          params: Record<string, unknown>,
        ): Promise<any> {
          return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              reader.off('line', listen);
              reject(new Error('MCP timed out: ' + errors));
            }, 30000);
            const listen = (line: string) => {
              const data = JSON.parse(line);
              if (data.id !== id) return;
              clearTimeout(timer);
              reader.off('line', listen);
              if (data.error) reject(new Error(JSON.stringify(data.error)));
              else resolve(data.result);
            };
            reader.on('line', listen);
            transport.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
          });
        }
        await request(1, 'initialize', {
          protocolVersion: '2024-11-05',
          capabilities: {},
          clientInfo: { name: 'isolated-markup-proof', version: '1' },
        });
        transport.stdin.write(
          JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n',
        );
        const result = await request(2, 'tools/call', {
          name: 'huandeng_editor_capture',
          arguments: {
            markup: true,
            deckId: snapshot.deckId,
            pageId: page.pageId,
            pageRevision: page.pageRevision,
            renderRevision: page.renderRevision,
          },
        });
        expect(result?.isError, JSON.stringify(result)).not.toBe(true);
        const picture = result.content.find((item: { type: string }) => item.type === 'image');
        expect(picture?.mimeType).toBe('image/png');
        const bytes = Buffer.from(picture.data, 'base64');
        expect(bytes.subarray(1, 4).toString()).toBe('PNG');
        const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
        expect(width / height).toBeCloseTo(16 / 9, 1);
        const browser = await chromium.launch({ headless: true });
        try {
          const viewer = await browser.newPage();
          const red = await viewer.evaluate(async (src) => {
            const im = new Image();
            im.src = src;
            await im.decode();
            const canvas = document.createElement('canvas');
            canvas.width = im.width;
            canvas.height = im.height;
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(im, 0, 0);
            const p = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            let n = 0;
            for (let i = 0; i < p.length; i += 4)
              if (p[i] > 130 && p[i + 1] < 75 && p[i + 2] > 20 && p[i + 2] < 145) n++;
            return n;
          }, 'data:image/png;base64,' + picture.data);
          expect(red).toBeGreaterThan(180);
        } finally {
          await browser.close();
        }
        const evidence = path.join(root, '.verification/klecks-ui/mcp-markup');
        await fs.mkdir(evidence, { recursive: true });
        await fs.writeFile(path.join(evidence, 'agent-image.png'), bytes);
        expect(await fs.readFile(source, 'utf8')).toBe(original);
        expect(await fs.readFile(metadata, 'utf8')).toBe(before);
        expect((await client.session()).metadataRevision).toBe(stable.metadataRevision);
        expect(await fs.stat(path.join(dir, 'media')).catch(() => null)).toBeNull();
      } finally {
        reader.close();
        transport.kill();
      }
    } finally {
      await server.close();
    }
  },
  55000,
);
