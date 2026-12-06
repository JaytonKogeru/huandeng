import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseCompanionDesktopProfile,
  readCompanionDesktopProfile,
} from './companion-desktop-profile';

const valid = {
  version: 1,
  browserOrigin: 'https://private.example',
  credential: 'A'.repeat(43),
  port: 4081,
};
describe('Editor companion profile', () => {
  it('accepts a pinned HTTPS origin, credential and loopback port', () => {
    expect(parseCompanionDesktopProfile(JSON.stringify(valid))).toEqual({
      port: 4081,
      proxy: { browserOrigin: valid.browserOrigin, credential: valid.credential },
    });
  });
  it('rejects unknown keys, HTTP, paths, invalid ports and malformed credentials', () => {
    for (const patch of [
      { another: 1 },
      { browserOrigin: 'http://private.example' },
      { browserOrigin: 'https://private.example/companion' },
      { port: 0 },
      { port: 8888.5 },
      { credential: 'incorrect' },
    ])
      expect(() => parseCompanionDesktopProfile(JSON.stringify({ ...valid, ...patch }))).toThrow();
  });
  it('leaves default local-only and rejects relative profile paths without disclosing the path', async () => {
    expect(await readCompanionDesktopProfile()).toEqual({ state: 'unconfigured' });
    expect(await readCompanionDesktopProfile('example.json')).toEqual({ state: 'invalid' });
  });
  it('refuses to consume a profile from the project itself', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'companion-profile-test-'));
    const file = path.join(root, 'profile.json');
    try {
      await fs.writeFile(file, JSON.stringify(valid));
      expect(await readCompanionDesktopProfile(file, root)).toEqual({ state: 'invalid' });
      expect(await readCompanionDesktopProfile(file)).toMatchObject({ state: 'ready' });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
