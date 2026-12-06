import { expect, it, vi } from 'vitest';
import { executeEditorDelivery } from './use-agent-control';

const delivery = {
  requestId: 'r',
  deckId: 'd',
  epoch: 'e',
  clientId: 'c',
  deliveryId: 'once',
  command: { type: 'state.read' },
};
it('rejects changed selection preconditions before any handler executes', async () => {
  const execute = vi.fn();
  const result = await executeEditorDelivery(
    { ...delivery, expected: { pageId: 'old' } },
    { getState: () => ({ pageId: 'new' }), execute },
  );
  expect(execute).not.toHaveBeenCalled();
  expect(result).toMatchObject({ error: { code: 'REVISION_CONFLICT' }, state: { pageId: 'new' } });
});
it('separates terminal acceptance from an operation which must run after acknowledgement', async () => {
  const dispose = vi.fn();
  const result = await executeEditorDelivery(delivery, {
    getState: () => ({ connected: true }),
    execute: async () => ({ result: { accepted: true }, afterAcknowledged: dispose }),
  });
  expect(dispose).not.toHaveBeenCalled();
  expect(result.result).toEqual({ accepted: true });
  await result.afterAcknowledged?.();
  expect(dispose).toHaveBeenCalledOnce();
});
it('returns the committed post-handler state and retains explicit command failures', async () => {
  let pageId = 'before';
  const result = await executeEditorDelivery(delivery, {
    getState: () => ({ pageId }),
    execute: async () => {
      pageId = 'after';
      return { changed: true };
    },
  });
  expect(result.state).toEqual({ pageId: 'after' });
  const failed = await executeEditorDelivery(delivery, {
    getState: () => ({ pageId }),
    execute: async () => {
      throw Object.assign(new Error('stale canvas'), { code: 'PAINT_REVISION_CONFLICT' });
    },
  });
  expect(failed).toMatchObject({
    error: { code: 'PAINT_REVISION_CONFLICT', message: 'stale canvas' },
    state: { pageId: 'after' },
  });
});
