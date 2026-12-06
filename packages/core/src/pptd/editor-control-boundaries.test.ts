import { describe, expect, it } from 'vitest';
import { EditorControl } from './editor-control';
import { validateEditorControlCommand } from './editor-control-contract';

function fixture() {
  let now = 1000;
  const broker = new EditorControl('deck', 'epoch', validateEditorControlCommand, () => now);
  const input = {
    clientId: 'editor-a',
    instanceId: 'instance-a',
    deckId: 'deck',
    commands: ['state.read', 'selection.set'],
    state: { pageId: 'original' },
  };
  const registration = broker.register('ui', input);
  const request = {
    requestId: 'request-a',
    clientId: 'editor-a',
    deckId: 'deck',
    epoch: 'epoch',
    command: { type: 'state.read' },
  };
  const owner = { clientId: 'editor-a', leaseId: registration.leaseId };
  return {
    broker,
    input,
    request,
    owner,
    advance: (milliseconds: number) => {
      now += milliseconds;
    },
  };
}

describe('Editor control validation and receipt boundaries', () => {
  it('does not invalidate admitted commands when a replacement fails state validation', () => {
    for (const invalidState of [null, { text: '界'.repeat(90 * 1024) }]) {
      const { broker, input, request, owner } = fixture();
      broker.submit('agent', request);
      broker.submit('agent', { ...request, requestId: 'request-b' });
      const delivered = broker.claim('ui', owner.clientId, owner.leaseId)!;
      const before = broker.list();
      expect(() =>
        broker.register('ui', { ...input, instanceId: 'replacement', state: invalidState }),
      ).toThrow();
      expect(broker.list()).toEqual(before);
      expect(broker.read('agent', request.requestId).status).toBe('running');
      expect(broker.read('agent', 'request-b').status).toBe('queued');
      broker.complete('ui', {
        ...owner,
        requestId: request.requestId,
        deliveryId: delivered.deliveryId,
        state: { pageId: 'original' },
        result: 'done',
      });
      expect(broker.claim('ui', owner.clientId, owner.leaseId)?.requestId).toBe('request-b');
    }
  });

  it('validates an entire heartbeat before changing state, commands or expiry', () => {
    const { broker, owner, advance } = fixture();
    advance(5000);
    const before = broker.list();
    expect(() =>
      broker.heartbeat('ui', {
        ...owner,
        state: { pageId: 'changed' },
        commands: ['state.read', 'state.read'],
      }),
    ).toThrow();
    expect(broker.list()).toEqual(before);
    expect(() =>
      broker.heartbeat('ui', { ...owner, state: null, commands: ['state.read'] }),
    ).toThrow();
    expect(broker.list()).toEqual(before);
    broker.heartbeat('ui', { ...owner, state: { pageId: 'changed' }, commands: ['state.read'] });
    expect(broker.list()[0]).toMatchObject({
      state: { pageId: 'changed' },
      commands: ['state.read'],
      lastSeenAt: 6000,
      expiresAt: 36000,
    });
  });

  it('checks UTF-8 bytes on acknowledgements before publishing state or completion', () => {
    const { broker, request, owner } = fixture();
    broker.submit('agent', request);
    const delivery = broker.claim('ui', owner.clientId, owner.leaseId)!;
    const acknowledgement = {
      ...owner,
      requestId: request.requestId,
      deliveryId: delivery.deliveryId,
      result: 'done',
      state: { text: '界'.repeat(90 * 1024) },
    };
    expect(() => broker.complete('ui', acknowledgement)).toThrow(/byte limit/);
    expect(broker.list()[0].state).toEqual({ pageId: 'original' });
    expect(broker.read('agent', request.requestId)).toMatchObject({ status: 'running' });
    expect(
      broker.complete('ui', { ...acknowledgement, state: { pageId: 'after' } }).acknowledged,
    ).toBe(true);
  });

  it('retains an indeterminate delivery identity after the execution deadline while preserving queued work', () => {
    const { broker, request, owner, advance } = fixture();
    broker.submit('agent', request);
    broker.submit('agent', { ...request, requestId: 'request-b' });
    const delivery = broker.claim('ui', owner.clientId, owner.leaseId)!;
    for (let index = 0; index < 9; index++) {
      advance(20000);
      broker.heartbeat('ui', owner);
    }
    expect(broker.read('agent', request.requestId)).toMatchObject({
      status: 'indeterminate',
      error: { code: 'EDITOR_EXECUTION_UNKNOWN' },
    });
    expect(broker.submit('agent', request).status).toBe('indeterminate');
    expect(() =>
      broker.complete('ui', {
        ...owner,
        requestId: request.requestId,
        deliveryId: delivery.deliveryId,
        result: 'late',
        state: {},
      }),
    ).toThrow(/no live delivery/);
    expect(broker.claim('ui', owner.clientId, owner.leaseId)?.requestId).toBe('request-b');
  });

  it('expires large result bodies without losing acknowledgement identity or allowing replay', () => {
    const { broker, request, owner } = fixture();
    const data = 'x'.repeat(23 * 1024 * 1024);
    let first: Record<string, unknown> | undefined;
    for (let index = 0; index < 3; index++) {
      const current = { ...request, requestId: `large-${index}` };
      broker.submit('agent', current);
      const delivery = broker.claim('ui', owner.clientId, owner.leaseId)!;
      const acknowledgement = {
        ...owner,
        requestId: current.requestId,
        deliveryId: delivery.deliveryId,
        result: data,
        state: { index },
      };
      broker.complete('ui', acknowledgement);
      if (index === 0) first = acknowledgement;
    }
    const receipt = broker.read('agent', 'large-0');
    expect(receipt).toMatchObject({ status: 'succeeded', resultExpired: true });
    expect(receipt.resultDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(receipt).not.toHaveProperty('result');
    expect(receipt).not.toHaveProperty('state');
    expect(broker.complete('ui', first).acknowledged).toBe(true);
    expect(broker.submit('agent', { ...request, requestId: 'large-0' })).toEqual(receipt);
    expect(broker.claim('ui', owner.clientId, owner.leaseId)).toBeNull();
  }, 15000);
});
