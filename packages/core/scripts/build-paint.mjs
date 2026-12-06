import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { patchKlecksCommands } from './patch-klecks-commands.mjs';
import { patchKlecksDirty } from './patch-klecks-dirty.mjs';
import { patchKlecksViewport } from './patch-klecks-viewport.mjs';

const upstream = 'https://github.com/bitbof/klecks.git';
export const klecksRevision = 'b86ba7d0edb2c48ad21ca58aae4775fccf329632';
const core = path.resolve(import.meta.dirname, '..');

function run(command, args, cwd, capture = false) {
  const result = spawnSync(command, args, {
    cwd,
    shell: process.platform === 'win32' && command === 'npm',
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + ' failed: ' + args.join(' '));
  return result.stdout?.trim();
}

async function copyNotices(source, target) {
  const notices = path.join(target, 'licenses');
  await fs.mkdir(notices, { recursive: true });
  await fs.copyFile(path.join(source, 'LICENSE'), path.join(notices, 'KLECKS-MIT.txt'));
  const upstreamNotices = [
    ['src/app/fonts/font-licenses.ts', 'KLECKS-FONT-NOTICES.txt'],
    ['src/app/script/klecks/ui/modals/licenses-dialog/licenses.ts', 'KLECKS-BUNDLED-NOTICES.txt'],
  ];
  for (const [file, name] of upstreamNotices)
    await fs.copyFile(path.join(source, file), path.join(notices, name));
  const lockfile = JSON.parse(await fs.readFile(path.join(source, 'package-lock.json'), 'utf8'));
  const packages = [];
  for (const item of Object.keys(lockfile.packages).filter((name) =>
    name.startsWith('node_modules/'),
  )) {
    const installed = path.join(source, item);
    let metadata;
    try {
      metadata = JSON.parse(await fs.readFile(path.join(installed, 'package.json'), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') continue; // Optional native builds for other platforms.
      throw error;
    }
    const names = (await fs.readdir(installed, { withFileTypes: true })).filter(
      (entry) => entry.isFile() && /^(licen[cs]e|copying|notice)([_.-]|$)/i.test(entry.name),
    );
    const folder = path.join(notices, 'npm', item);
    if (names.length) await fs.mkdir(folder, { recursive: true });
    for (const { name } of names)
      await fs.copyFile(path.join(installed, name), path.join(folder, name));
    packages.push({
      path: item,
      name: metadata.name,
      version: metadata.version,
      license: metadata.license,
      files: names.map(({ name }) => name),
    });
  }
  await fs.writeFile(
    path.join(notices, 'INDEX.json'),
    JSON.stringify(
      {
        source: upstream,
        revision: klecksRevision,
        scope: 'Upstream notices plus the locked install closure, including build tools',
        packages,
      },
      null,
      2,
    ) + '\n',
  );
}

export async function stagePaint(output) {
  const temporaryRoot = await fs.realpath(os.tmpdir());
  const source = await fs.mkdtemp(path.join(temporaryRoot, 'huandeng-klecks-'));
  try {
    run('git', ['init', '--quiet'], source);
    run('git', ['fetch', '--quiet', '--depth=1', upstream, klecksRevision], source);
    run('git', ['checkout', '--quiet', '--detach', 'FETCH_HEAD'], source);
    if (run('git', ['rev-parse', 'HEAD'], source, true) !== klecksRevision)
      throw new Error('Klecks source revision does not match the release pin.');
    await patchKlecksViewport(source);
    await patchKlecksDirty(source);
    await patchKlecksCommands(source);
    // Upstream logo art is not under the code's MIT license. The host supplies its own.
    await fs.writeFile(
      path.join(source, 'src/app/img/klecks-logo.png'),
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=',
        'base64',
      ),
    );
    run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], source);
    for (const step of ['lang:build', 'icon:build']) run('npm', ['run', step], source);
    run('npm', ['run', 'build:embed', '--', '--no-cache'], source);
    const dist = path.join(source, 'dist');
    const target = path.join(output, 'paint');
    await fs.access(path.join(dist, 'embed.js'));
    await fs.mkdir(target, { recursive: true });
    await fs.cp(dist, target, { recursive: true, filter: (name) => !name.endsWith('.map') });
    for (const file of [
      'index.html',
      'paint-frame.js',
      'paint-command-contract.js',
      'paint-inspector.css',
      'huandeng-paint.svg',
    ])
      await fs.copyFile(path.join(core, 'paint', file), path.join(target, file));
    await copyNotices(source, target);
    console.log('HUANDENG Paint staged (Klecks ' + klecksRevision + ')');
  } finally {
    await fs.rm(source, { recursive: true, force: true });
  }
}
