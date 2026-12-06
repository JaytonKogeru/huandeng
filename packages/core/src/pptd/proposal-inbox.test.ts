import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { proposalHash } from './proposal';
import { type ProposalDecision, ProposalInbox } from './proposal-inbox';
import { openPptdStore } from './store';
import type { TransactionRequest } from './types';

describe('optional proposal review', () => {
  let root: string;
  let store: Awaited<ReturnType<typeof openPptdStore>>;
  let inbox: ProposalInbox;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-proposals-'));
    await fs.mkdir(path.join(root, 'pages'));
    await fs.writeFile(
      path.join(root, 'deck.pptd'),
      'title: Proposal test\nsize: [960, 540]\npages: [pages/one.page]\n',
    );
    await fs.writeFile(path.join(root, 'pages/one.page'), 'elements: []\nnotes: original\n');
    for (let attempt = 0; ; attempt++) {
      try {
        store = await openPptdStore({
          entryPath: path.join(root, 'deck.pptd'),
          stateDir: path.join(root, 'state'),
        });
        break;
      } catch (error) {
        const failure = error as { code?: string; details?: { causeCode?: string } };
        if (
          attempt >= 31 ||
          failure.code !== 'WRITER_LOCKED' ||
          !['EACCES', 'EADDRINUSE', 'EPERM'].includes(failure.details?.causeCode ?? '')
        )
          throw error;
        const replacementRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'huandeng-proposals-'));
        await fs.cp(root, replacementRoot, { recursive: true });
        await fs.rm(root, { recursive: true, force: true });
        root = replacementRoot;
      }
    }
    inbox = new ProposalInbox(store, path.join(root, 'proposals'));
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await store?.close();
    await fs.rm(root, { recursive: true, force: true });
  });
  const request = (notes = 'proposed'): TransactionRequest => {
    const snapshot = store.getSnapshot();
    return {
      requestId: randomUUID(),
      deckId: snapshot.deckId,
      actor: 'test-agent',
      expected: {
        pages: { [snapshot.pages[0].pageId]: snapshot.pages[0].pageRevision },
        metadata: snapshot.metadataRevision,
      },
      operations: [{ op: 'page.notes.set', pageId: snapshot.pages[0].pageId, text: notes }],
    };
  };
  const submit = async () => {
    const transaction = request();
    return inbox.submit({
      transaction,
      previewHash: proposalHash(transaction),
      title: 'Change notes',
    });
  };
  const decision = async (
    id: string,
    action: 'accept' | 'reject' = 'accept',
  ): Promise<ProposalDecision> => {
    const detail = await inbox.detail(id, true);
    return {
      decision: action,
      previewHash: detail.previewHash,
      epoch: detail.epoch,
      approvalNonce: detail.approvalNonce ?? '',
    };
  };

  it('persists a preview without writing the slide and does not give Agent tokens approval nonces', async () => {
    const before = await fs.readFile(path.join(root, 'pages/one.page'), 'utf8');
    const item = await submit();
    const detail = await inbox.detail(item.id, false);
    expect(detail.approvalNonce).toBeUndefined();
    expect(detail.before.pages[0].data.notes).toBe('original');
    expect(detail.after.pages[0].data.notes).toBe('proposed');
    expect(await fs.readFile(path.join(root, 'pages/one.page'), 'utf8')).toBe(before);
    expect(await new ProposalInbox(store, path.join(root, 'proposals')).list()).toHaveLength(1);
  });
  it('keeps a Canvas handoff editable, review-only, and undoable on its scoped page', async () => {
    const snapshot = store.getSnapshot();
    const { pageId, pageRevision } = snapshot.pages[0];
    const element = {
      elementId: 'canvas-handoff-ink',
      elementType: 'line',
      bounds: [20, 20, 60, 30] as [number, number, number, number],
      viewBox: [60, 30],
      points: '0,15 30,7 60,15',
      inkStroke: true,
      inkPreset: 'pen',
      inkOutline: '0,12 30,4 60,12 60,18 30,10 0,18',
      border: { color: '#168277', width: 5 },
    };
    const brief = (): TransactionRequest => ({
      requestId: randomUUID(),
      deckId: snapshot.deckId,
      actor: 'canvas-agent-test',
      expected: { pages: { [pageId]: pageRevision } },
      operations: [{ op: 'element.add', pageId, element }],
    });
    const file = path.join(root, 'pages/one.page');
    const original = await fs.readFile(file, 'utf8');
    const reject = brief();
    const cancelled = await inbox.submit({
      transaction: reject,
      previewHash: proposalHash(reject),
      title: 'Cancelled drawing',
    });
    await inbox.decide(cancelled.id, await decision(cancelled.id, 'reject'), true);
    expect(await fs.readFile(file, 'utf8')).toBe(original);
    const transaction = brief();
    const proposed = await inbox.submit({
      transaction,
      previewHash: proposalHash(transaction),
      title: 'Editable drawing',
    });
    expect((await inbox.detail(proposed.id, false)).after.pages[0].data.elements).toEqual([
      expect.objectContaining(element),
    ]);
    expect(await fs.readFile(file, 'utf8')).toBe(original);
    await inbox.decide(proposed.id, await decision(proposed.id), true);
    expect(store.getSnapshot().pages[0].data.elements[0]).toMatchObject(element);
    const applied = await inbox.detail(proposed.id, true);
    expect(applied.receipt?.operationId).toBeTruthy();
    await store.undo(applied.receipt!.operationId);
    expect(store.getSnapshot().pages[0].data.elements).toEqual([]);
  });
  it('keeps the first ink object stable through a human recolor and another author continuing the page', async () => {
    const page = store.getSnapshot().pages[0];
    const authored = {
      elementId: 'first-author',
      elementType: 'line',
      bounds: [80, 30, 100, 80] as [number, number, number, number],
      viewBox: [100, 80],
      inkStroke: true,
      inkPreset: 'pen',
      points: '0,2 46,30 98,77',
      inkOutline: '0,0 48,29 100,76 97,80 44,32 0,4',
      border: { color: '#168277', width: 5 },
    };
    const tx = (
      actor: string,
      operations: TransactionRequest['operations'],
    ): TransactionRequest => ({
      requestId: randomUUID(),
      deckId: store.getSnapshot().deckId,
      actor,
      expected: { pages: { [page.pageId]: store.getSnapshot().pages[0].pageRevision } },
      operations,
    });
    await store.commit(
      tx('agent', [{ op: 'element.add', pageId: page.pageId, element: authored }]),
    );
    const saved = store.getSnapshot().pages[0];
    const recolored = await store.commit(
      tx('human', [
        {
          op: 'element.patch',
          pageId: page.pageId,
          elementId: authored.elementId,
          set: { 'border.color': '#245bca' },
        },
      ]),
    );
    const seen = store.getSnapshot().pages[0];
    expect(seen.pageRevision).not.toBe(saved.pageRevision);
    expect(seen.renderRevision).not.toBe(saved.renderRevision);
    const expectedStroke = { ...authored, border: { ...authored.border, color: '#245bca' } };
    expect(seen.data.elements).toEqual([expectedStroke]);
    const followOn = {
      ...authored,
      elementId: 'follow-on',
      bounds: [150, 105, 100, 80] as [number, number, number, number],
      border: { ...authored.border, color: '#e4b524' },
    };
    const later = await store.commit(
      tx('agent-follow-on', [
        {
          op: 'element.add',
          pageId: page.pageId,
          element: followOn,
        },
      ]),
    );
    expect(store.getSnapshot().pages[0].data.elements).toEqual([expectedStroke, followOn]);
    await store.undo(later.operationId);
    expect(store.getSnapshot().pages[0].data.elements).toEqual([expectedStroke]);
    await store.undo(recolored.operationId);
    expect(store.getSnapshot().pages[0].data.elements).toEqual([authored]);
  });
  it('leaves a failed precommit transition reviewable without consuming its nonce', async () => {
    const item = await submit();
    const accepted = await decision(item.id);
    const rename = fs.rename.bind(fs);
    const fault = vi.spyOn(fs, 'rename').mockImplementation(async (source, target) => {
      if (String(target).endsWith(item.id + '.json')) throw new Error('inbox EIO');
      return rename(source, target);
    });
    await expect(inbox.decide(item.id, accepted, true)).rejects.toThrow('inbox EIO');
    expect((await inbox.detail(item.id, false)).status).toBe('pending');
    expect(store.getSnapshot().pages[0].data.notes).toBe('original');
    fault.mockRestore();
    expect((await inbox.decide(item.id, accepted, true)).status).toBe('accepted');
  });
  it('reconciles an applying record with its durable receipt after the final inbox write fails', async () => {
    const item = await submit();
    const accepted = await decision(item.id);
    const rename = fs.rename.bind(fs);
    let writes = 0;
    const fault = vi.spyOn(fs, 'rename').mockImplementation(async (source, target) => {
      if (String(target).endsWith(item.id + '.json') && ++writes > 1)
        throw new Error('receipt EIO');
      return rename(source, target);
    });
    const applied = await inbox.decide(item.id, accepted, true);
    expect(applied.status).toBe('accepted');
    expect(store.getSnapshot().pages[0].data.notes).toBe('proposed');
    fault.mockRestore();
    const reopened = new ProposalInbox(store, path.join(root, 'proposals'));
    const recovered = await reopened.detail(item.id, false);
    expect(recovered.status).toBe('accepted');
    expect(recovered.receipt?.operationId).toBe(applied.receipt?.operationId);
    expect(await store.history()).toHaveLength(1);
  });
  it('isolates a receipt lookup failure and persists a reviewable record across reopening', async () => {
    const broken = await submit();
    const other = await submit();
    const file = path.join(root, 'proposals', broken.id + '.json');
    const record = JSON.parse(await fs.readFile(file, 'utf8'));
    record.status = 'applying';
    await fs.writeFile(file, JSON.stringify(record));
    const lookup = vi
      .spyOn(store, 'transactionReceipt')
      .mockRejectedValue(new Error('receipt collision'));
    const reopened = new ProposalInbox(store, path.join(root, 'proposals'));
    expect(await reopened.list()).toHaveLength(2);
    expect((await reopened.detail(other.id, false)).status).toBe('pending');
    expect(await reopened.detail(broken.id, false)).toMatchObject({
      status: 'needs-rebase',
      failure: expect.stringContaining('receipt collision'),
    });
    expect(JSON.parse(await fs.readFile(file, 'utf8')).status).toBe('needs-rebase');
    lookup.mockRestore();
    expect(await new ProposalInbox(store, path.join(root, 'proposals')).list()).toHaveLength(2);
  });
  it('does not strand a decision in applying when both commit and receipt lookup fail', async () => {
    const item = await submit();
    const accepted = await decision(item.id);
    vi.spyOn(store, 'commitReviewed').mockRejectedValue(new Error('commit unavailable'));
    vi.spyOn(store, 'transactionReceipt').mockRejectedValue(new Error('receipt unavailable'));
    await expect(inbox.decide(item.id, accepted, true)).rejects.toThrow('commit unavailable');
    expect(await inbox.detail(item.id, true)).toMatchObject({
      status: 'needs-rebase',
      failure: expect.stringContaining('receipt unavailable'),
    });
    expect(await new ProposalInbox(store, path.join(root, 'proposals')).list()).toHaveLength(1);
  });
  it('retries loading after a transient directory read failure', async () => {
    await submit();
    const reopened = new ProposalInbox(store, path.join(root, 'proposals'));
    const fault = vi.spyOn(fs, 'readdir').mockRejectedValueOnce(new Error('directory EIO'));
    await expect(reopened.list()).rejects.toThrow('directory EIO');
    fault.mockRestore();
    expect(await reopened.list()).toHaveLength(1);
  });
  it('notifies an already open inbox after submit and decision', async () => {
    const changed = vi.fn();
    const unsubscribe = inbox.subscribe(changed);
    const item = await submit();
    expect(changed).toHaveBeenCalledTimes(1);
    await inbox.decide(item.id, await decision(item.id, 'reject'), true);
    expect(changed.mock.calls.length).toBeGreaterThan(1);
    unsubscribe();
  });
  it('requires UI authority even when a valid nonce is copied', async () => {
    const item = await submit();
    const accepted = await decision(item.id);
    await expect(inbox.decide(item.id, accepted, false)).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    expect(store.getSnapshot().pages[0].data.notes).toBe('original');
    expect((await inbox.decide(item.id, accepted, true)).status).toBe('accepted');
  });
  it('atomically consumes approval and commits once under concurrent replay', async () => {
    const item = await submit();
    const accepted = await decision(item.id);
    const results = await Promise.allSettled([
      inbox.decide(item.id, accepted, true),
      inbox.decide(item.id, accepted, true),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(store.getSnapshot().pages[0].data.notes).toBe('proposed');
    await expect(inbox.decide(item.id, accepted, true)).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
    });
    const detail = await inbox.detail(item.id, true);
    expect(detail.approval).toMatchObject({ source: 'editor-ui', proposalHash: item.previewHash });
    expect(detail.receipt?.operationId).toBeTruthy();
  });
  it('rejects hash and epoch substitution, and rejects a stale proposal after an ordinary authorized edit', async () => {
    const item = await submit();
    const accepted = await decision(item.id);
    await expect(
      inbox.decide(item.id, { ...accepted, previewHash: 'other' }, true),
    ).rejects.toThrow();
    await expect(inbox.decide(item.id, { ...accepted, epoch: 'other' }, true)).rejects.toThrow();
    await store.commit(request('saved separately'));
    expect((await inbox.list())[0].status).toBe('needs-rebase');
    await expect(inbox.decide(item.id, accepted, true)).rejects.toMatchObject({
      code: 'REVISION_CONFLICT',
    });
    expect(store.getSnapshot().pages[0].data.notes).toBe('saved separately');
  });
  it('rejects without touching the document and does not allow the receipt to approve another proposal', async () => {
    const a = await submit();
    const b = await submit();
    const rejection = await decision(a.id, 'reject');
    await expect(inbox.decide(b.id, rejection, true)).rejects.toThrow();
    expect((await inbox.decide(a.id, rejection, true)).status).toBe('rejected');
    expect(store.getSnapshot().pages[0].data.notes).toBe('original');
  });

  it('creates an independent page subset with a new hash, new review and preserved read dependencies', async () => {
    const initial = store.getSnapshot();
    await store.commit({
      ...request(),
      expected: { metadata: initial.metadataRevision, manifest: initial.manifestRevision },
      operations: [{ op: 'page.add', page: { elements: [], notes: 'second original' } }],
    });
    const snapshot = store.getSnapshot();
    const transaction = request('first proposed');
    transaction.expected.pages = Object.fromEntries(
      snapshot.pages.map((page) => [page.pageId, page.pageRevision]),
    );
    transaction.operations.push({
      op: 'page.notes.set',
      pageId: snapshot.pages[1].pageId,
      text: 'second proposed',
    });
    const original = await inbox.submit({ transaction, previewHash: proposalHash(transaction) });
    const chosen = await inbox.subset(
      original.id,
      { pageIds: [snapshot.pages[0].pageId], previewHash: original.previewHash },
      true,
    );
    expect(chosen.id).not.toBe(original.id);
    expect(chosen.previewHash).not.toBe(original.previewHash);
    expect(store.getSnapshot().pages[0].data.notes).toBe('original');
    await expect(inbox.decide(chosen.id, await decision(original.id), true)).rejects.toThrow();
    await inbox.decide(chosen.id, await decision(chosen.id), true);
    expect(store.getSnapshot().pages[0].data.notes).toBe('first proposed');
    expect(store.getSnapshot().pages[1].data.notes).toBe('second original');
    expect((await inbox.detail(original.id, true)).status).toBe('needs-rebase');
  });
  it('does not accept an older persisted review without its authoritative render baseline', async () => {
    const item = await submit();
    const file = path.join(root, 'proposals', `${item.id}.json`);
    const saved = JSON.parse(await fs.readFile(file, 'utf8'));
    delete saved.guard;
    await fs.writeFile(file, JSON.stringify(saved));
    const reopened = new ProposalInbox(store, path.join(root, 'proposals'));
    const detail = await reopened.detail(item.id, true);
    expect(detail.status).toBe('needs-rebase');
    await expect(
      reopened.decide(
        item.id,
        {
          decision: 'accept',
          previewHash: detail.previewHash,
          epoch: detail.epoch,
          approvalNonce: detail.approvalNonce ?? '',
        },
        true,
      ),
    ).rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    expect(store.getSnapshot().pages[0].data.notes).toBe('original');
  });
});
