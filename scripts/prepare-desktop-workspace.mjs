import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopRuntimeDependencies } from './desktop-runtime-dependencies.mjs';
import { copyDesktopNotices } from './desktop-third-party-notices.mjs';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destination = path.resolve(process.argv[2]);
const require = createRequire(path.join(repository, 'packages', 'core', 'package.json'));
const { parse, stringify } = require('yaml');
const lockfile = parse(await fs.readFile(path.join(repository, 'pnpm-lock.yaml'), 'utf8'));
const workspace = JSON.parse(await fs.readFile(path.join(repository, 'package.json'), 'utf8'));

const core = path.join(repository, 'packages', 'core');
const desktop = path.join(repository, 'packages', 'desktop');
const coreManifest = JSON.parse(await fs.readFile(path.join(core, 'package.json'), 'utf8'));
const desktopManifest = JSON.parse(await fs.readFile(path.join(desktop, 'package.json'), 'utf8'));
const runtime = await desktopRuntimeDependencies(core);
const coreFiles = [
  'huandeng.js',
  'README.md',
  'LICENSE-perfect-freehand.txt',
  'src/pptd/project-entry.cjs',
  'src/pptd/project-initialize.cjs',
  'src/pptd/session-files.cjs',
  'dist/editor',
];
const packageRoot = (name) => path.join(destination, 'packages', name);
const copy = async (source, target, files) => {
  for (const file of files) {
    await fs.mkdir(path.dirname(path.join(target, file)), { recursive: true });
    await fs.cp(path.join(source, file), path.join(target, file), { recursive: true });
  }
};
await fs.mkdir(destination);
await copy(core, packageRoot('core'), [...coreFiles, ...runtime.files]);
await copy(
  desktop,
  packageRoot('desktop'),
  desktopManifest.files.filter((file) => !['plugins', 'third-party'].includes(file)),
);
await copyDesktopNotices(
  path.join(repository, 'packages', 'core'),
  path.join(destination, 'packages', 'desktop', 'third-party'),
);
const desktopRelease = JSON.parse(await fs.readFile(path.join(desktop, 'release.json'), 'utf8'));
if (typeof desktopRelease.version !== 'string' || !desktopRelease.version.trim())
  throw new Error('The desktop release version is missing.');
desktopManifest.version = desktopRelease.version;
await fs.writeFile(
  path.join(packageRoot('desktop'), 'package.json'),
  JSON.stringify(desktopManifest, null, 2) + '\n',
);
execFileSync(
  process.execPath,
  [
    path.join(repository, 'plugins', 'huandeng', 'scripts', 'build-package.mjs'),
    '--target',
    'local',
    '--output',
    path.join(packageRoot('desktop'), 'plugins'),
  ],
  { cwd: repository, windowsHide: true },
);
coreManifest.dependencies = runtime.dependencies;
coreManifest.huandengDesktopRuntime = true;
coreManifest.bin = { huandeng: './huandeng.js' };
coreManifest.files = [...coreFiles, ...runtime.files];
delete coreManifest.exports;
delete coreManifest.scripts;
await fs.writeFile(
  path.join(packageRoot('core'), 'package.json'),
  JSON.stringify(coreManifest, null, 2) + '\n',
);
const coreImporter = lockfile.importers['packages/core'];
coreImporter.dependencies = Object.fromEntries(
  Object.keys(runtime.dependencies).map((name) => {
    if (!coreImporter.dependencies?.[name])
      throw new Error(`Missing locked runtime dependency: ${name}`);
    return [name, coreImporter.dependencies[name]];
  }),
);
await fs.writeFile(
  path.join(destination, 'desktop-runtime.json'),
  `${JSON.stringify(runtime, null, 2)}\n`,
);
lockfile.settings = { ...lockfile.settings, injectWorkspacePackages: true };
await fs.writeFile(path.join(destination, 'pnpm-lock.yaml'), stringify(lockfile));
await fs.writeFile(
  path.join(destination, 'pnpm-workspace.yaml'),
  'packages:\n  - packages/*\ninjectWorkspacePackages: true\n',
);
await fs.writeFile(
  path.join(destination, 'package.json'),
  `${JSON.stringify({ name: 'huandeng-desktop-build', private: true, packageManager: workspace.packageManager }, null, 2)}\n`,
);
process.stdout.write(`${destination}\n`);
