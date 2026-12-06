import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, expect, it, vi } from 'vitest';
import { HuandengClient, readSessionDiscovery } from './client';
import { createMcpServer } from './mcp';
import { projectTestDirectory } from './project-directory.test-utils';
import { createPptdStaticServer } from './static-server';

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.reverse().splice(0)) await cleanup();
  vi.unstubAllEnvs();
});
async function fixture() {
  const scratch = await projectTestDirectory('functional-parity-');
  const root = path.join(scratch, 'project');
  const clientRoot = path.join(scratch, 'client');
  await fs.mkdir(path.join(root, 'pages'), { recursive: true });
  await fs.mkdir(clientRoot);
  const entry = path.join(root, 'deck.pptd');
  await fs.writeFile(entry, 'title: Agent parity\nsize: [960,540]\npages: [pages/a.page]\n');
  await fs.writeFile(
    path.join(root, 'pages/a.page'),
    JSON.stringify({
      elements: [
        {
          elementId: 'one',
          elementType: 'shape',
          bounds: [10, 20, 100, 100],
          content: { shape: 'rect', fill: '#ff0000' },
        },
        {
          elementId: 'two',
          elementType: 'shape',
          bounds: [200, 40, 100, 100],
          content: { shape: 'rect', fill: '#0000ff' },
        },
      ],
    }),
  );
  await fs.writeFile(path.join(root, 'README.md'), 'Original evidence\n');
  await fs.writeFile(path.join(clientRoot, 'huandeng.html'), '<!doctype html>');
  vi.stubEnv('HUANDENG_DECK', entry);
  vi.stubEnv('HUANDENG_RUNTIME_DIR', path.join(scratch, 'runtime'));
  vi.stubEnv('HUANDENG_READ_ONLY', '0');
  const server = await createPptdStaticServer({ port: 0, clientRoot });
  cleanups.push(() => server.close());
  const keys = await readSessionDiscovery({ entry, url: server.url });
  const request = (route: string, body?: unknown, token = keys.agentToken) =>
    fetch(server.url + '/__pptd' + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-huandeng-token': token, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const ui = await (
    await fetch(server.url + '/__pptd/auth/ui', {
      method: 'POST',
      headers: { 'x-huandeng-launcher': keys.launcherToken },
    })
  ).json();
  const writer = new HuandengClient(server.url, keys.agentToken, keys.epoch);
  const snapshot = await writer.session();
  const mcpServer = createMcpServer(() => writer);
  const mcp = new Client({ name: 'parity-test', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await mcpServer.connect(serverTransport);
  await mcp.connect(clientTransport);
  cleanups.push(async () => {
    await mcp.close();
    await mcpServer.close();
  });
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await mcp.callTool({ name, arguments: args });
    expect(result.isError, JSON.stringify(result)).not.toBe(true);
    const content = result.content as { type: string; text?: string }[];
    return JSON.parse(content.find((block) => block.type === 'text')!.text!);
  };
  return { root, request, ui, writer, snapshot, call, mcp };
}

it('uses real MCP/HTTP with explicit renderer ownership, bounded command validation and exact receipt retry', async () => {
  const { request, ui, snapshot, call } = await fixture();
  const registration = {
    clientId: 'actual-editor',
    instanceId: 'first-mount',
    deckId: snapshot.deckId,
    commands: ['state.read', 'selection.set'],
    state: { pageId: snapshot.pages[0].pageId },
  };
  expect((await request('/editor/register', registration)).status).toBe(403);
  const registered = await (await request('/editor/register', registration, ui.token)).json();
  const listed = await call('huandeng_editor', { action: 'clients' });
  expect(listed).toMatchObject({
    deckId: snapshot.deckId,
    epoch: snapshot.epoch,
    clients: [{ clientId: 'actual-editor' }],
  });
  expect(JSON.stringify(listed)).not.toContain(registered.leaseId);
  expect(JSON.stringify(listed)).not.toContain(ui.token);
  const capture = await (await request('/auth/capture', {})).json();
  expect((await request('/editor/clients', undefined, capture.token)).status).toBe(403);
  const envelope = {
    requestId: randomUUID(),
    deckId: snapshot.deckId,
    epoch: snapshot.epoch,
    clientId: 'actual-editor',
    command: { type: 'state.read' },
  };
  expect(
    (
      await request('/editor/execute', {
        ...envelope,
        command: { type: 'state.read', script: 'x' },
      })
    ).status,
  ).toBe(400);
  const receiver = request(
    '/editor/commands?clientId=actual-editor&leaseId=' + registered.leaseId,
    undefined,
    ui.token,
  );
  const execution = call('huandeng_editor', { action: 'execute', request: envelope });
  const delivered = await (await receiver).json();
  expect(delivered.requestId).toBe(envelope.requestId);
  const result = {
    clientId: 'actual-editor',
    leaseId: registered.leaseId,
    requestId: envelope.requestId,
    deliveryId: delivered.deliveryId,
    result: { pageId: snapshot.pages[0].pageId },
    state: { pageId: snapshot.pages[0].pageId },
  };
  expect((await request('/editor/results', result)).status).toBe(403);
  expect((await request('/editor/results', result, ui.token)).status).toBe(200);
  expect(await execution).toMatchObject({ status: 'succeeded', requestId: envelope.requestId });
  expect(await call('huandeng_editor', { action: 'execute', request: envelope })).toMatchObject({
    status: 'succeeded',
  });
  expect(
    await call('huandeng_editor', { action: 'receipt', requestId: envelope.requestId }),
  ).toMatchObject({ status: 'succeeded' });
  expect(
    (
      await request('/editor/execute', {
        ...envelope,
        command: { type: 'selection.set', pageId: 'changed' },
      })
    ).status,
  ).toBe(409);
}, 15000);

it('plans through MCP without writes, applies real writer operations, redoes, reads files and checks export scope', async () => {
  const { root, request, snapshot, call, writer } = await fixture();
  const page = snapshot.pages[0];
  const before = await fs.readFile(path.join(root, page.path), 'utf8');
  const plan = await call('huandeng_authoring_plan', {
    requestId: randomUUID(),
    deckId: snapshot.deckId,
    actor: 'parity-agent',
    pageId: page.pageId,
    pageRevision: page.pageRevision,
    action: {
      kind: 'align',
      elementIds: ['one', 'two'],
      alignment: 'left',
      reference: 'selection',
    },
  });
  expect(await fs.readFile(path.join(root, page.path), 'utf8')).toBe(before);
  expect(plan.preview.previewHash).toMatch(/^sha256:/);
  const saved = await call('huandeng_apply', {
    transaction: plan.transaction,
    previewHash: plan.preview.previewHash,
  });
  const changed = await writer.session();
  expect(changed.pages[0].data.elements.map((element) => element.bounds?.[0])).toEqual([10, 10]);
  const undone = await call('huandeng_revert', {
    operationId: saved.operationId,
    requestId: randomUUID(),
    actor: 'parity-agent',
  });
  const redone = await call('huandeng_project_action', {
    action: 'redo',
    deckId: snapshot.deckId,
    operationId: undone.operationId,
    requestId: randomUUID(),
  });
  expect(redone.operationId).toBeTruthy();
  expect(
    (await writer.session()).pages[0].data.elements.map((element) => element.bounds?.[0]),
  ).toEqual([10, 10]);
  const preview = await call('huandeng_project_action', {
    action: 'file.preview',
    path: 'README.md',
  });
  expect(JSON.stringify(preview)).toContain('Original evidence');
  expect(await call('huandeng_project_action', { action: 'cut.read' })).toMatchObject({
    deckId: snapshot.deckId,
    cutSheets: [],
  });
  const capabilities = await call('huandeng_capabilities', { domain: 'document' });
  expect(capabilities.operations['cut.replace']).toBeTruthy();
  expect(capabilities.operations['page.timeline.set']).toBeTruthy();
  const control = await call('huandeng_capabilities', { domain: 'editor' });
  expect(control.commands.some((command: { type: string }) => command.type === 'paint')).toBe(true);
  expect(
    (await request('/assets/convert-gif', { name: 'invalid.mp4', base64: 'not base64' })).status,
  ).toBe(400);
  for (const expectedVersionId of ['pinned', null])
    expect((await request('/export', { format: 'zip', expectedVersionId })).status).toBe(400);
  for (const route of ['/render', '/export']) {
    for (const invalid of [
      { pageId: 3 },
      { pageId: '' },
      { occurrenceId: null },
      { occurrenceId: false },
    ])
      expect((await request(route, { format: 'png', ...invalid })).status).toBe(400);
  }
  for (const format of ['pdf', 'pptx'])
    expect((await request('/export', { format, expectedVersionId: null })).status).toBe(400);
  const coverage = await call('huandeng_capabilities', { domain: 'coverage' });
  expect(coverage.authoring.entries.length).toBeGreaterThan(20);
  expect(
    coverage.desktop.entries.some((entry: { id: string }) => entry.id === 'video.playback'),
  ).toBe(true);
  expect(coverage.paint.operations).toHaveLength(37);
  expect((await request('/proposals/nonexistent/decision', { decision: 'accept' })).status).toBe(
    403,
  );
}, 20000);
