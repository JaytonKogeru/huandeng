import path from 'node:path';
import { createServer } from 'vite';
import { createViteConfig } from '../vite/config.ts';
import { closePptdServer } from '../vite/routes/pptd.ts';
import type { LaunchOptions } from './launch.ts';

export async function createDevelopmentServer(entryPath: string, options: LaunchOptions) {
  const config = await createViteConfig({
    userCwd: path.dirname(entryPath),
    config: { agent: { enabled: false } },
  });
  config.server = {
    ...config.server,
    host: '127.0.0.1',
    port: options.port ?? 4850,
    strictPort: true,
    open: false,
  };
  const server = await createServer(config);
  try {
    await server.listen();
    return server;
  } catch (error) {
    await closePptdServer(server);
    await server.close();
    throw error;
  }
}
