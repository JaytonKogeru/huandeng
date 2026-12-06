import { describe, expect, it } from 'vitest';
import { EditorControl } from './editor-control';
import { validateEditorControlCommand } from './editor-control-contract';

function fixture() {
  let now = 1000;
  const broker = new EditorControl('deck', 'epoch', validateEditorControlCommand, () => now);
  const body = {
    clientId: 'editor-a',
    instanceId: 'instance-a',
    deckId: 'deck',
    commands: ['state.read', 'selection.set', 'desktop'],
    state: { pageId: 'page-a' },
  };
  const registration = broker.register('ui-a', body);
  const request = {
    requestId: 'request-a',
    deckId: 'deck',
    epoch: 'epoch',
    clientId: 'editor-a',
    command: { type: 'state.read' },
  };
  return {
    broker,
    body,
    registration,
    request,
    advance: (amount: number) => {
      now += amount;
    },
  };
}

describe('explicit live Editor command delivery', () => {
  it('delivers once, saves an exact acknowledgement and rejects changed retries', () => {
    const { broker, request, registration } = fixture();
    expect(broker.submit('agent', request).status).toBe('queued');
    const delivery = broker.claim('ui-a', 'editor-a', registration.leaseId)!;
    expect(delivery.command).toEqual({ type: 'state.read' });
    expect(broker.claim('ui-a', 'editor-a', registration.leaseId)).toBeNull();
    expect(broker.submit('agent', request).status).toBe('running');
    const result = {
      clientId: 'editor-a',
      leaseId: registration.leaseId,
      requestId: request.requestId,
      deliveryId: delivery.deliveryId,
      result: { pageId: 'page-a' },
      state: { pageId: 'page-a' },
    };
    expect(broker.complete('ui-a', result).acknowledged).toBe(true);
    expect(broker.complete('ui-a', result).acknowledged).toBe(true);
    expect(broker.submit('agent', request)).toMatchObject({
      status: 'succeeded',
      result: { pageId: 'page-a' },
    });
    expect(broker.claim('ui-a', 'editor-a', registration.leaseId)).toBeNull();
    expect(() =>
      broker.submit('agent', { ...request, command: { type: 'selection.set', pageId: 'page-b' } }),
    ).toThrow(/identical/);
    expect(() => broker.complete('ui-a', { ...result, result: { pageId: 'page-b' } })).toThrow(
      /differs/,
    );
  });

  it('isolates renderer identities, receipt callers and acknowledgement authority', () => {
    const { broker, request, registration, body } = fixture();
    broker.register('ui-b', { ...body, clientId: 'editor-b', instanceId: 'instance-b' });
    broker.submit('agent-a', request);
    expect(() => broker.register('ui-b', body)).toThrow(/owned/);
    expect(() => broker.claim('ui-b', 'editor-a', registration.leaseId)).toThrow(
      /another renderer/,
    );
    expect(() => broker.read('agent-b', request.requestId)).toThrow(/No editor receipt/);
    const delivery = broker.claim('ui-a', 'editor-a', registration.leaseId)!;
    expect(() =>
      broker.complete('ui-a', {
        clientId: 'editor-a',
        leaseId: registration.leaseId,
        requestId: request.requestId,
        deliveryId: 'wrong',
        result: {},
        state: {},
      }),
    ).toThrow(/acknowledgement/);
    expect(broker.read('agent-a', request.requestId).status).toBe('running');
    expect(delivery.clientId).toBe('editor-a');
    expect(JSON.stringify(broker.list())).not.toContain(registration.leaseId);
    expect(JSON.stringify(broker.list())).not.toContain('ui-a');
  });

  it('rejects stale project epochs, unspecified clients and unknown scripts before delivery', () => {
    const { broker, request, registration } = fixture();
    expect(() => broker.submit('agent', { ...request, epoch: 'old' })).toThrow(/epoch changed/);
    expect(() => broker.submit('agent', { ...request, clientId: 'other' })).toThrow(
      /not connected/,
    );
    expect(() =>
      broker.submit('agent', {
        ...request,
        command: { type: 'eval', script: 'deleteEverything()' },
      }),
    ).toThrow(/Unsupported/);
    expect(() =>
      broker.submit('agent', { ...request, command: { type: 'state.read', javascript: 'x' } }),
    ).toThrow(/not supported/);
    expect(broker.claim('ui-a', 'editor-a', registration.leaseId)).toBeNull();
  });

  it('distinguishes undelivered disconnect from ambiguous delivered work and never replays either', () => {
    const { broker, request, body, registration, advance } = fixture();
    broker.submit('agent', request);
    const second = { ...request, requestId: 'request-b' };
    broker.submit('agent', second);
    broker.claim('ui-a', 'editor-a', registration.leaseId);
    advance(30_001);
    expect(broker.list()).toEqual([]);
    expect(broker.read('agent', request.requestId).status).toBe('indeterminate');
    expect(broker.read('agent', second.requestId).status).toBe('failed');
    const replacement = broker.register('ui-a', { ...body, instanceId: 'instance-new' });
    expect(broker.submit('agent', request).status).toBe('indeterminate');
    expect(broker.claim('ui-a', 'editor-a', replacement.leaseId)).toBeNull();
  });

  it('resolves a waiting receiver and caller from real submission and acknowledgement', async () => {
    const { broker, request, registration } = fixture();
    const deliveryPromise = broker.next('ui-a', 'editor-a', registration.leaseId);
    broker.submit('agent', request);
    const resultPromise = broker.wait('agent', request.requestId);
    const delivery = (await deliveryPromise)!;
    broker.complete('ui-a', {
      clientId: 'editor-a',
      leaseId: registration.leaseId,
      requestId: request.requestId,
      deliveryId: delivery.deliveryId,
      result: 42,
      state: {},
    });
    expect(await resultPromise).toMatchObject({ status: 'succeeded', result: 42 });
  });

  it('bounds pending requests and does not accept a replacement instance late acknowledgement', () => {
    const { broker, request, body, registration } = fixture();
    for (let index = 0; index < 16; index++)
      broker.submit('agent', { ...request, requestId: 'request-' + index });
    expect(() => broker.submit('agent', { ...request, requestId: 'overflow' })).toThrow(
      /queue is full/,
    );
    const delivery = broker.claim('ui-a', 'editor-a', registration.leaseId)!;
    const replacement = broker.register('ui-a', { ...body, instanceId: 'new-instance' });
    expect(replacement.leaseId).not.toBe(registration.leaseId);
    expect(() =>
      broker.complete('ui-a', {
        clientId: 'editor-a',
        leaseId: registration.leaseId,
        requestId: delivery.requestId,
        deliveryId: delivery.deliveryId,
        state: {},
        result: {},
      }),
    ).toThrow(/another renderer/);
    expect(broker.read('agent', delivery.requestId).status).toBe('indeterminate');
  });
});
