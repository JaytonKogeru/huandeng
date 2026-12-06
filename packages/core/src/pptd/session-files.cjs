const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

function runtimeRoot() {
  return (
    process.env.HUANDENG_RUNTIME_DIR ??
    path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), '.local', 'state'), 'Huandeng')
  );
}

function loopbackOrigin(value) {
  const local = new URL(value);
  if (
    local.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(local.hostname) ||
    local.username ||
    local.password ||
    local.search ||
    local.hash ||
    local.pathname !== '/'
  )
    throw new Error('Huandeng connects only to a local loopback editor.');
  return local.origin;
}

function projectKey(entry) {
  return process.platform === 'win32' ? entry.toLowerCase() : entry;
}

function entryKey(entry) {
  return createHash('sha256').update(projectKey(entry)).digest('hex');
}

function discoveryPath(entry, readerUrl) {
  const key = entryKey(entry);
  return readerUrl
    ? path.join(
        runtimeRoot(),
        'read-only-sessions',
        key,
        new URL(loopbackOrigin(readerUrl)).port + '.json',
      )
    : path.join(runtimeRoot(), 'sessions', key + '.json');
}

async function list(directory, matches) {
  return (await fs.readdir(directory).catch(() => []))
    .filter(matches)
    .sort()
    .slice(0, 64)
    .map((name) => path.join(directory, name));
}

async function discoveryFiles({ entry, url, includeReaders = true }) {
  const writers = entry
    ? [discoveryPath(entry)]
    : await list(path.join(runtimeRoot(), 'sessions'), (name) => name.endsWith('.json'));
  if (!includeReaders) return writers;
  const root = path.join(runtimeRoot(), 'read-only-sessions');
  if (entry)
    return writers.concat(
      url
        ? [discoveryPath(entry, url)]
        : await list(path.join(root, entryKey(entry)), (name) => /^\d{1,5}\.json$/.test(name)),
    );
  if (!url) return writers;
  const groups = await list(root, (name) => /^[a-f0-9]{64}$/.test(name));
  const port = new URL(loopbackOrigin(url)).port;
  return writers.concat(groups.map((group) => path.join(group, port + '.json')));
}

async function readDiscoveryRecord(file) {
  const stats = await fs.stat(file);
  if (
    !stats.isFile() ||
    stats.size > 262144 ||
    (process.platform !== 'win32' && stats.mode & 0o077)
  )
    throw new Error('Invalid discovery record.');
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

module.exports = {
  discoveryFiles,
  discoveryPath,
  loopbackOrigin,
  projectKey,
  readDiscoveryRecord,
  runtimeRoot,
};
