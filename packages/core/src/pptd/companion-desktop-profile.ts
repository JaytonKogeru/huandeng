import fs from 'node:fs/promises';
import path from 'node:path';
import { type CompanionProxy, createCompanionBoundary } from './companion-boundary';

export type CompanionDesktopProfile = { port: number; proxy: CompanionProxy };

export function parseCompanionDesktopProfile(json: string): CompanionDesktopProfile {
  const value: unknown = JSON.parse(json);
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid private companion profile.');
  const data = value as Record<string, unknown>;
  if (
    Object.keys(data).sort().join(',') !== 'browserOrigin,credential,port,version' ||
    data.version !== 1 ||
    typeof data.port !== 'number' ||
    !Number.isInteger(data.port) ||
    data.port < 1024 ||
    data.port > 65535 ||
    typeof data.browserOrigin !== 'string' ||
    typeof data.credential !== 'string'
  )
    throw new Error('Invalid private companion profile.');
  const proxy = { browserOrigin: data.browserOrigin, credential: data.credential };
  const boundary = createCompanionBoundary(proxy);
  return { port: data.port, proxy: { ...proxy, browserOrigin: boundary.browserOrigin } };
}

/** Path originates only from the desktop process environment, never HTTP or a project. */
export async function readCompanionDesktopProfile(file?: string, projectRoot?: string) {
  if (!file) return { state: 'unconfigured' } as const;
  try {
    if (!path.isAbsolute(file) || (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/u.test(file)))
      throw new Error('Use an absolute local profile path.');
    const info = await fs.lstat(file);
    if (!info.isFile() || info.size > 4096) throw new Error('Invalid private companion profile.');
    const real = await fs.realpath(file);
    if (projectRoot) {
      const relative = path.relative(await fs.realpath(projectRoot), real);
      if (
        !relative ||
        (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep))
      )
        throw new Error('Keep the proxy profile outside the Project.');
    }
    const handle = await fs.open(real, 'r');
    try {
      const data = Buffer.alloc(4097);
      const { bytesRead } = await handle.read(data);
      if (bytesRead > 4096) throw new Error('Invalid private companion profile.');
      return {
        state: 'ready',
        profile: parseCompanionDesktopProfile(data.toString('utf8', 0, bytesRead)),
      } as const;
    } finally {
      await handle.close();
    }
  } catch {
    // Do not echo a path, proxy origin or credentials from a malformed profile.
    return { state: 'invalid' } as const;
  }
}
