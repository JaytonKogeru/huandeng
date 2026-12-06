import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { projectTestDirectory } from './project-directory.test-utils';
import { createPptdStaticServer } from './static-server';

afterEach(() => vi.unstubAllEnvs());

describe('packaged Paint static frame', () => {
  it('serves the local staged frame and blocks frame network connections by CSP', async () => {
    const root = await projectTestDirectory('huandeng-paint-static-');
    try {
      const clientRoot = path.join(root, 'client');
      const paint = path.join(clientRoot, 'paint');
      await fs.mkdir(paint, { recursive: true });
      await fs.writeFile(path.join(clientRoot, 'huandeng.html'), '<title>Editor</title>');
      await fs.writeFile(path.join(paint, 'index.html'), '<title>HUANDENG Paint</title>');
      await fs.writeFile(path.join(paint, 'embed.js'), 'window.Klecks = function Klecks() {};');
      vi.stubEnv('HUANDENG_RUNTIME_DIR', path.join(root, 'runtime'));
      const server = await createPptdStaticServer({ clientRoot, port: 0 });
      try {
        for (const route of ['/paint', '/paint/']) {
          const index = await fetch(server.url + route);
          expect(index.status).toBe(200);
          expect(index.headers.get('content-security-policy')).toContain("connect-src 'none'");
          expect(index.headers.get('content-security-policy')).toContain("frame-ancestors 'self'");
          expect(index.headers.get('cache-control')).toBe('no-store');
          expect(await index.text()).toContain('HUANDENG Paint');
        }
        const script = await fetch(server.url + '/paint/embed.js');
        expect(script.headers.get('content-type')).toContain('text/javascript');
        expect(await script.text()).toContain('window.Klecks');
        expect((await fetch(server.url + '/paint/missing.js')).status).toBe(404);
        expect((await fetch(server.url + '/paint/', { method: 'POST' })).status).toBe(405);
        const editor = await fetch(server.url + '/huandeng');
        expect(editor.headers.get('content-security-policy')).toBeNull();
      } finally {
        await server.close();
      }
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
