import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { verifyDesktopLocalDependencies } from './desktop-runtime-dependencies.mjs';
import { desktopSourceMapBytes } from './prune-desktop-sourcemaps.mjs';

const application = await fs.realpath(path.resolve(process.argv[2]));
const desktopModules = await verifyDesktopLocalDependencies(application);
const desktopPackage = JSON.parse(
  await fs.readFile(path.join(application, 'package.json'), 'utf8'),
);
const desktopRelease = JSON.parse(
  await fs.readFile(path.join(application, 'release.json'), 'utf8'),
);
if (
  typeof desktopRelease.version !== 'string' ||
  !desktopRelease.version.trim() ||
  desktopPackage.version !== desktopRelease.version
)
  throw new Error('The packaged desktop manifest does not match the release version.');
let directories = 0;
let relativeExecutableLinks = 0;

async function inspect(directory) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) {
      const target = await fs.readlink(file);
      const resolved = await fs.realpath(file);
      const relative = path.relative(application, resolved);
      const targetInfo = await fs.stat(file);
      if (
        path.isAbsolute(target) ||
        path.isAbsolute(relative) ||
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        targetInfo.isDirectory()
      ) {
        throw new Error(`Desktop package contains a nonportable link: ${file} -> ${target}`);
      }
      relativeExecutableLinks++;
    } else if (entry.isDirectory()) {
      directories++;
      await inspect(file);
    } else if (
      path.relative(application, file).split(path.sep)[0] === 'node_modules' &&
      (await desktopSourceMapBytes(file))
    ) {
      throw new Error(`Desktop package retains a dependency source map: ${file}`);
    }
  }
}

await inspect(application);
const noticeIndex = JSON.parse(
  await fs.readFile(path.join(application, 'third-party', 'index.json'), 'utf8'),
);
for (const name of [
  'echarts',
  'react',
  '@fortawesome/free-solid-svg-icons',
  '@fortawesome/free-regular-svg-icons',
  '@fortawesome/free-brands-svg-icons',
]) {
  const library = noticeIndex.packages.find((item) => item.name === name);
  if (!library?.notices.length) throw new Error(`Missing bundled editor license: ${name}`);
  for (const file of library.notices)
    await fs.access(path.join(application, 'third-party', library.directory, file));
}
const core = path.join(application, 'node_modules', '@open-slide', 'core');
const corePackage = JSON.parse(await fs.readFile(path.join(core, 'package.json'), 'utf8'));
if (desktopPackage.dependencies?.['@open-slide/core'] !== corePackage.version)
  throw new Error('The desktop manifest still refers to a build-time dependency path.');
for (const relative of [
  'pnpm-lock.yaml',
  'node_modules/.modules.yaml',
  'node_modules/.pnpm-workspace-state-v1.json',
  'node_modules/.pnpm/lock.yaml',
]) {
  const exists = await fs.lstat(path.join(application, relative)).then(
    () => true,
    (error) => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    },
  );
  if (exists) throw new Error('A pnpm staging file remains in the portable Editor: ' + relative);
}
await fs.access(path.join(core, 'dist', 'editor', 'huandeng.html'));
for (const file of ['project-entry.cjs', 'project-initialize.cjs', 'session-files.cjs'])
  await fs.access(path.join(core, 'src', 'pptd', file));
for (const file of ['dist/huandeng/dev.js', 'dist/vite/index.js', 'dist/cli/bin.js', 'bin.js']) {
  const present = await fs.stat(path.join(core, file)).then(
    () => true,
    (error) => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    },
  );
  if (present) throw new Error('Desktop package contains a development entry: ' + file);
}
if (corePackage.dependencies?.vite)
  throw new Error('Desktop package still declares the development Vite runtime.');
const plugin = path.join(application, 'plugins', 'huandeng');
for (const file of [
  'skills/huandeng-story/SKILL.md',
  'skills/huandeng-story/references/production-design.md',
  'skills/huandeng-story/references/asset-evidence.md',
  'content-manifest.json',
  'scripts/configure.mjs',
  'scripts/doctor.mjs',
  'scripts/launch-mcp.mjs',
  'scripts/runtime.mjs',
])
  await fs.access(path.join(plugin, file));
const pluginManifest = JSON.parse(await fs.readFile(path.join(plugin, 'plugin.json'), 'utf8'));
const contentManifest = JSON.parse(
  await fs.readFile(path.join(plugin, 'content-manifest.json'), 'utf8'),
);
if (contentManifest.schemaVersion !== 1 || contentManifest.version !== pluginManifest.version)
  throw new Error('The packaged plugin content manifest has a different version.');
for (const [relative, expectedHash] of Object.entries(contentManifest.files)) {
  if (relative.split(/[\\/]/).includes('..') || path.isAbsolute(relative))
    throw new Error('The packaged plugin manifest contains an invalid path.');
  const hash = createHash('sha256')
    .update(await fs.readFile(path.join(plugin, relative)))
    .digest('hex');
  if (hash !== expectedHash) throw new Error(`The packaged plugin file differs: ${relative}`);
}
const storySkillSha256 = contentManifest.files['skills/huandeng-story/SKILL.md'];
if (!/^[a-f0-9]{64}$/.test(storySkillSha256 ?? ''))
  throw new Error('The packaged plugin manifest omits its Story skill hash.');
const output = execFileSync(process.execPath, [path.join(core, 'huandeng.js'), '--help'], {
  cwd: application,
  encoding: 'utf8',
  windowsHide: true,
});
if (!output.includes('HUANDENG Editor'))
  throw new Error('The packaged document service did not start.');
process.stdout.write(
  `${JSON.stringify({ portable: true, nodeLinker: 'hoisted', desktopModules: desktopModules.files.length, desktopVersion: desktopPackage.version, coreVersion: corePackage.version, pluginVersion: pluginManifest.version, storySkillSha256, directories, relativeExecutableLinks })}\n`,
);
