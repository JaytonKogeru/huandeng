import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  desktopRuntimeDependencies,
  verifyDesktopLocalDependencies,
} from './desktop-runtime-dependencies.mjs';
import { productManifests, setProductVersion } from './set-product-version.mjs';
import { compareDesktopBuilds, verifyReplaceableBuild } from './verify-replaceable-build.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('product publication cannot invoke an inherited npm publisher', () => {
  const guard = path.join(root, 'scripts/guard-product-publish.mjs');
  const check = spawnSync(process.execPath, [guard, '--check'], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
  const blocked = spawnSync(process.execPath, [guard], { encoding: 'utf8' });
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /npm publication is disabled/);
});

test('product version updates all native-client metadata and rejects inconsistent input', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-version-'));
  try {
    for (const file of productManifests) {
      await fs.mkdir(path.dirname(path.join(directory, file)), { recursive: true });
      await fs.writeFile(
        path.join(directory, file),
        JSON.stringify({ version: '0.22.2', retained: file }),
      );
    }
    await assert.rejects(setProductVersion('0.23.0; publish', directory));
    assert.equal((await setProductVersion('0.23.0', directory)).previous, '0.22.2');
    for (const file of productManifests) {
      assert.deepEqual(JSON.parse(await fs.readFile(path.join(directory, file), 'utf8')), {
        version: '0.23.0',
        retained: file,
      });
    }
    const first = path.join(directory, productManifests[0]);
    await fs.writeFile(first, JSON.stringify({ version: '0.24.0' }));
    await assert.rejects(setProductVersion('0.25.0', directory), /disagree/);
    assert.equal(JSON.parse(await fs.readFile(first, 'utf8')).version, '0.24.0');
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('desktop dependency graph retains scientific export while excluding browser-only duplicates', async () => {
  const { dependencies, files } = await desktopRuntimeDependencies(
    path.join(root, 'packages/core'),
  );
  for (const name of ['playwright', 'katex', 'fflate', '@modelcontextprotocol/sdk'])
    assert.ok(dependencies[name], name);
  for (const name of [
    'echarts',
    'lucide-react',
    'emoji-picker-react',
    'shadcn',
    'vite',
    '@vitejs/plugin-react',
    '@tailwindcss/vite',
  ])
    assert.equal(dependencies[name], undefined, name);
  assert.ok(files.includes('dist/huandeng/bin.js'));
  assert.ok(!files.includes('dist/huandeng/dev.js'));
});

async function desktopModuleFixture(t, files) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-desktop-modules-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(directory, file)), { recursive: true });
    await fs.writeFile(path.join(directory, file), content);
  }
  return directory;
}

test('the desktop package whitelist includes the complete local native module graph', async (t) => {
  const desktop = path.join(root, 'packages/desktop');
  const manifest = JSON.parse(await fs.readFile(path.join(desktop, 'package.json'), 'utf8'));
  const directory = await desktopModuleFixture(t, {
    'package.json': JSON.stringify(manifest),
  });
  for (const file of manifest.files.filter((name) => /\.(?:(?:c|m)?js|json)$/.test(name)))
    await fs.copyFile(path.join(desktop, file), path.join(directory, file));
  const { files } = await verifyDesktopLocalDependencies(directory);
  assert.ok(files.includes('main.cjs'));
  assert.ok(files.includes('preload.cjs'));
  assert.ok(files.includes('new-project-preload.cjs'));
  assert.ok(files.includes('agent-control.cjs'));

  // Reproduce the actual omitted-whitelist regression, not just a missing listed file.
  manifest.files = manifest.files.filter((file) => file !== 'agent-control.cjs');
  await fs.writeFile(path.join(directory, 'package.json'), JSON.stringify(manifest));
  await fs.rm(path.join(directory, 'agent-control.cjs'));
  await assert.rejects(
    verifyDesktopLocalDependencies(directory),
    /Missing packaged desktop dependency: main\.cjs -> \.\/agent-control\.cjs/,
  );
  const verifier = spawnSync(
    process.execPath,
    [path.join(root, 'scripts/verify-desktop-package.mjs'), directory],
    { encoding: 'utf8', windowsHide: true },
  );
  assert.equal(verifier.status, 1);
  assert.match(
    verifier.stderr,
    /Missing packaged desktop dependency: main\.cjs -> \.\/agent-control\.cjs/,
  );
});

test('desktop dependency checks cover lazy imports, preload dependencies and cycles without execution', async (t) => {
  const directory = await desktopModuleFixture(t, {
    'package.json': JSON.stringify({ main: 'main.cjs', files: ['main.cjs', 'preload.cjs'] }),
    'main.cjs': `throw new Error('Entry points must not execute during package validation');
require('electron');
require('node:fs');
const example = 'require("./not-a-dependency.cjs")';
// require('./also-not-a-dependency.cjs');
require('./helper');
import('./lazy.mjs');
`,
    'helper.js': "if (false) require('./nested');\n",
    'nested/index.js': "require('../helper'); require('../config.json');\n",
    'config.json': '{}',
    'lazy.mjs': "export { value } from './leaf.mjs';\n",
    'leaf.mjs': 'export const value = 1;\n',
    'preload.cjs': "require('./preload-only.cjs');\n",
    'preload-only.cjs': 'module.exports = {};\n',
  });
  assert.deepEqual((await verifyDesktopLocalDependencies(directory)).files, [
    'helper.js',
    'lazy.mjs',
    'leaf.mjs',
    'main.cjs',
    'nested/index.js',
    'preload-only.cjs',
    'preload.cjs',
  ]);
  await fs.rm(path.join(directory, 'preload-only.cjs'));
  await assert.rejects(
    verifyDesktopLocalDependencies(directory),
    /Missing packaged desktop dependency: preload\.cjs -> \.\/preload-only\.cjs/,
  );
  await fs.writeFile(path.join(directory, 'preload-only.cjs'), 'module.exports = {};\n');
  await fs.rm(path.join(directory, 'leaf.mjs'));
  await assert.rejects(
    verifyDesktopLocalDependencies(directory),
    /Missing packaged desktop dependency: lazy\.mjs -> \.\/leaf\.mjs/,
  );
});

test('desktop module validation rejects dependencies outside the packaged application', async (t) => {
  const directory = await desktopModuleFixture(t, {
    'outside.cjs': 'module.exports = {};\n',
    'app/package.json': JSON.stringify({ main: 'main.cjs' }),
    'app/main.cjs': "require('../outside.cjs');\n",
  });
  await assert.rejects(
    verifyDesktopLocalDependencies(path.join(directory, 'app')),
    /Desktop module escapes the application package/,
  );
});

test('package replacement rejects personal additions and modified files before deletion', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-replace-'));
  try {
    const data = new Map([
      ['HUANDENG Editor.exe', 'synthetic executable'],
      [
        'huandeng-build.json',
        JSON.stringify({ product: 'HUANDENG Editor', productVersion: '0.23.0' }),
      ],
    ]);
    const files = {};
    for (const [file, content] of data) {
      await fs.writeFile(path.join(directory, file), content);
      files[file] = {
        bytes: Buffer.byteLength(content),
        sha256: createHash('sha256').update(content).digest('hex'),
      };
    }
    await fs.writeFile(
      path.join(directory, 'huandeng-content.json'),
      JSON.stringify({ schemaVersion: 1, productVersion: '0.23.0', files }),
    );
    assert.equal((await verifyReplaceableBuild(directory)).replaceable, true);
    const personal = path.join(directory, 'Research.pptd');
    await fs.writeFile(personal, 'must remain');
    await assert.rejects(verifyReplaceableBuild(directory), /Unowned file/);
    assert.equal(await fs.readFile(personal, 'utf8'), 'must remain');
    await fs.rm(personal);
    await fs.writeFile(path.join(directory, 'HUANDENG Editor.exe'), 'modified executable');
    await assert.rejects(verifyReplaceableBuild(directory), /Modified application file/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('two clean desktop builds allow only the build timestamp to differ', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-repro-'));
  const revision = '1'.repeat(40);
  const fixture = async (name, builtAt, overrides = {}) => {
    const folder = path.join(directory, name);
    await fs.mkdir(folder);
    const files = {};
    const marker = {
      product: 'HUANDENG Editor',
      productVersion: '0.24.0',
      sourceRevision: revision,
      sourceDirty: false,
      builtAt,
      ...overrides.marker,
    };
    for (const [file, content] of [
      ['HUANDENG Editor.exe', overrides.exe ?? 'synthetic executable'],
      ['huandeng-build.json', JSON.stringify(marker)],
      ['huandeng-runtime.json', JSON.stringify({ dependencies: ['synthetic'] })],
    ]) {
      await fs.writeFile(path.join(folder, file), content);
      files[file] = {
        bytes: Buffer.byteLength(content),
        sha256: createHash('sha256').update(content).digest('hex'),
      };
    }
    await fs.writeFile(
      path.join(folder, 'huandeng-content.json'),
      JSON.stringify({
        schemaVersion: 1,
        productVersion: marker.productVersion,
        sourceRevision: marker.sourceRevision,
        files,
      }),
    );
    return folder;
  };
  try {
    const a = await fixture('a', '2026-01-01T01:00:00.000Z');
    const b = await fixture('b', '2026-01-01T02:00:00.000Z');
    const c = await fixture('c', '2026-01-01T02:00:00.000Z', { exe: 'different executable' });
    const d = await fixture('d', '2026-01-01T02:00:00.000Z', { marker: { sourceDirty: true } });
    assert.equal((await compareDesktopBuilds(a, b)).filesPerBuild, 3);
    await assert.rejects(compareDesktopBuilds(a, c), /HUANDENG Editor\.exe/);
    await assert.rejects(compareDesktopBuilds(a, d), /clean/);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
});
