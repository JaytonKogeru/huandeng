const { text: desktopText } = require('./locale.cjs');
const { spawn } = require('node:child_process');
const { existsSync } = require('node:fs');
const fs = require('node:fs/promises');
const net = require('node:net');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { resolveProjectEntry } = require('./project-entry.cjs');

const source = path.join(__dirname, '../core/src/pptd/session-files.cjs');
const {
  discoveryFiles,
  discoveryPath,
  loopbackOrigin,
  projectKey,
  readDiscoveryRecord,
  runtimeRoot,
} = require(
  existsSync(source)
    ? source
    : path.join(__dirname, 'node_modules/@open-slide/core/src/pptd/session-files.cjs'),
);

async function recordAt(url, entryPath, readOnly) {
  const origin = loopbackOrigin(url);
  const files = readOnly
    ? [discoveryPath(entryPath, origin), discoveryPath(entryPath)]
    : [discoveryPath(entryPath)];
  for (const file of files) {
    try {
      const record = await readDiscoveryRecord(file);
      if (record.protocol === 2 && loopbackOrigin(record.url) === origin) return record;
    } catch {}
  }
  throw new Error('Reopen this Project in the current HUANDENG Editor.');
}

async function readSession(record, entryPath) {
  const url = loopbackOrigin(record.url);
  if (typeof record.agentToken !== 'string') throw new Error('Invalid session discovery record.');
  const response = await fetch(`${url}/__pptd/session`, {
    headers: { 'x-huandeng-token': record.agentToken },
    signal: AbortSignal.timeout(2000),
    redirect: 'error',
  });
  if (!response.ok)
    throw new Error(desktopText('文档服务返回 {status}。', { status: response.status }));
  const snapshot = await response.json();
  if (record.epoch !== snapshot.epoch)
    throw new Error('The local writer session changed. Reopen the Project.');
  if (projectKey(await fs.realpath(snapshot.entry)) !== projectKey(entryPath)) {
    throw new Error(desktopText('这个文档服务属于另一个项目。'));
  }
  return snapshot;
}

async function existingService(entryPath, readOnly) {
  const legacyMessage = () =>
    desktopText('这个项目仍由旧版文档服务打开。请关闭旧版编辑器或终端服务，然后重新打开项目。');
  for (const file of await discoveryFiles({ entry: entryPath, includeReaders: readOnly })) {
    let record;
    let snapshot;
    try {
      record = await readDiscoveryRecord(file);
    } catch {
      continue;
    }
    if (record.protocol !== 2) {
      try {
        await fetch(loopbackOrigin(record.url) + '/__pptd/health', {
          signal: AbortSignal.timeout(1000),
          redirect: 'error',
        });
      } catch {
        continue;
      }
      throw new Error(legacyMessage());
    }
    try {
      snapshot = await readSession(record, entryPath);
    } catch {
      continue;
    }
    if (
      snapshot.desktopProtocol !== 2 ||
      !['live-drawing', 'proposals', 'selection-leases', 'close-guard'].every((value) =>
        snapshot.capabilities?.includes(value),
      )
    )
      throw new Error(legacyMessage());
    if (snapshot.writable === readOnly) {
      // Earlier builds wrote a reader into the shared writer record. Leave that reader intact.
      if (!readOnly && file === discoveryPath(entryPath))
        throw new Error(desktopText('这个项目已经以另一种读写模式打开。请先关闭原会话。'));
      continue;
    }
    return {
      entryPath,
      url: record.url,
      readOnly,
      owned: false,
      title: snapshot.title,
      capabilities: snapshot.capabilities,
    };
  }
  return null;
}

async function coreLauncher() {
  const candidates = [
    path.join(__dirname, 'node_modules', '@open-slide', 'core', 'huandeng.js'),
    path.resolve(__dirname, '..', 'core', 'huandeng.js'),
  ];
  for (const candidate of candidates) {
    try {
      await fs.access(path.join(path.dirname(candidate), 'dist', 'huandeng', 'bin.js'));
      return candidate;
    } catch {}
  }
  throw new Error(
    desktopText(
      'HUANDENG 文档服务尚未构建。请先运行 corepack pnpm --filter @open-slide/core build。',
    ),
  );
}

function availablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function startService(entry, options = {}) {
  const entryPath = await resolveProjectEntry(entry);
  if (path.extname(entryPath).toLowerCase() !== '.pptd') {
    throw new Error(desktopText('请选择项目中的 .pptd 文件。'));
  }
  const readOnly = Boolean(options.readOnly);
  const existing = await existingService(entryPath, readOnly);
  if (existing) return existing;
  const launcher = await coreLauncher();
  const port = await availablePort();
  const url = `http://127.0.0.1:${port}`;
  const args = [launcher, 'open', entryPath, '--port', String(port), '--no-browser'];
  if (readOnly) args.push('--read-only');
  const child = spawn(process.execPath, args, {
    cwd: path.dirname(entryPath),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', HUANDENG_DESKTOP_HOST: '1' },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  let output = '';
  let exit;
  let spawnError;
  const recordOutput = (chunk) => {
    output = `${output}${chunk}`.slice(-16000);
    options.onLog?.(chunk.toString());
  };
  child.stdout.on('data', recordOutput);
  child.stderr.on('data', recordOutput);
  child.once('error', (error) => {
    spawnError = error;
  });
  child.once('exit', (code, signal) => {
    exit = { code, signal };
  });
  const service = { entryPath, url, readOnly, owned: true, child, title: '' };
  const deadline = Date.now() + 60000;
  try {
    while (Date.now() < deadline) {
      if (spawnError) throw spawnError;
      if (exit) {
        for (const line of output.split(/\r?\n/).reverse()) {
          let failure;
          try {
            failure = JSON.parse(line);
          } catch {
            continue;
          }
          if (failure?.code === 'WRITER_LOCKED' && typeof failure.message === 'string')
            throw Object.assign(new Error(failure.message), { code: failure.code });
        }
        throw new Error(
          desktopText('文档服务未能启动（{status}）。\n{output}', {
            status: exit.code ?? exit.signal,
            output,
          }),
        );
      }
      try {
        const snapshot = await readSession(await recordAt(url, entryPath, readOnly), entryPath);
        if (snapshot.desktopProtocol !== 2) throw new Error(desktopText('文档服务需要重新构建。'));
        service.title = snapshot.title;
        service.capabilities = snapshot.capabilities ?? [];
        return service;
      } catch (error) {
        if (error.message === desktopText('文档服务需要重新构建。')) throw error;
      }
      await delay(120);
    }
    throw new Error(desktopText('等待文档服务超时。\n{output}', { output }));
  } catch (error) {
    await stopService(service);
    throw error;
  }
}

async function stopService(service) {
  if (!service?.owned || !service.child) return;
  const child = service.child;
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once('exit', resolve));
  if (child.connected) child.send({ type: 'huandeng:shutdown' }, () => {});
  else child.kill();
  const finished = await Promise.race([exited.then(() => true), delay(12000).then(() => false)]);
  if (!finished) {
    child.kill();
    await Promise.race([exited, delay(2000)]);
  }
}

async function readUiSession(service) {
  const record = await recordAt(service.url, service.entryPath, service.readOnly);
  if (typeof record.launcherToken !== 'string')
    throw new Error('The local writer session changed. Reopen the Project.');
  const response = await fetch(`${service.url}/__pptd/auth/ui`, {
    method: 'POST',
    headers: { 'x-huandeng-launcher': record.launcherToken },
    signal: AbortSignal.timeout(2000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error('The local editor could not establish its UI session.');
  const capability = await response.json();
  if (capability.epoch !== record.epoch)
    throw new Error('The local writer restarted. Reopen the Project.');
  return capability;
}

async function controlServiceClose(service, action, leaseId) {
  const record = await recordAt(service.url, service.entryPath, service.readOnly);
  const response = await fetch(`${service.url}/__pptd/close-guard`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-huandeng-launcher': record.launcherToken,
    },
    body: JSON.stringify({ action, leaseId }),
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.message || 'The document service could not confirm safe closing.');
  if (result.epoch !== record.epoch)
    throw new Error('The writer restarted while preparing to close. Try again.');
  return result;
}

module.exports = {
  startService,
  stopService,
  discoveryPath,
  runtimeRoot,
  readUiSession,
  controlServiceClose,
};
