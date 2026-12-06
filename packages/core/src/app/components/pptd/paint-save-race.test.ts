import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

const source = readFileSync(new URL('../../../../paint/paint-frame.js', import.meta.url), 'utf8');

async function harness() {
  const origin = 'http://localhost';
  const messages: {
    type: string;
    id?: string | number;
    png?: ArrayBuffer;
    psd?: ArrayBuffer;
    error?: string;
  }[] = [];
  const timers = new Map<number, () => void>();
  const parent = { postMessage: (message: (typeof messages)[number]) => messages.push(message) };
  let receive = async (_event: { source: unknown; origin: string; data: unknown }) => {};
  let submit = async (_ok: () => void, _fail: () => void) => {};
  let generation = 1;
  let sequence = 0;
  let timerId = 0;
  runInNewContext(source, {
    ArrayBuffer,
    DataView,
    Blob,
    URL,
    crypto: { randomUUID: () => '00000000-0000-4000-8000-' + String(++sequence).padStart(12, '0') },
    setTimeout: (callback: () => void) => {
      timers.set(++timerId, callback);
      return timerId;
    },
    clearTimeout: (id: number) => timers.delete(id),
    document: { getElementById: () => ({ textContent: '', hidden: true }), body: {} },
    window: {
      parent,
      location: { origin },
      addEventListener: (_: string, listener: typeof receive) => {
        receive = listener;
      },
      Klecks: class {
        constructor(options: { onSubmit: typeof submit }) {
          submit = options.onSubmit;
        }
        openProject() {}
        readPSD() {
          return { width: 960, height: 540, layers: [{}] };
        }
        getPNG() {
          return new Blob([new Uint8Array([generation])]);
        }
        getPSD() {
          return new Blob([new Uint8Array([generation, 1])]);
        }
      },
    },
  });
  const send = (data: unknown) => receive({ source: parent, origin, data });
  await send({ type: 'huandeng-paint:open', width: 960, height: 540 });
  return {
    messages,
    submit: (ok: () => void, fail: () => void) => submit(ok, fail),
    send,
    edit: () => {
      generation++;
    },
    timeout: () => {
      for (const callback of [...timers.values()]) callback();
    },
  };
}

it('retries the timed-out payload and acknowledges its original artwork, never a newer submission', async () => {
  const frame = await harness();
  const clean: string[] = [];
  await frame.submit(
    () => clean.push('A'),
    () => {},
  );
  const first = frame.messages.find((message) => message.type === 'huandeng-paint:save');
  expect(first?.id).toBeTypeOf('string');
  frame.timeout();
  frame.edit();
  await frame.submit(
    () => clean.push('B'),
    () => {},
  );
  const retries = frame.messages.filter((message) => message.type === 'huandeng-paint:save');
  expect(retries).toHaveLength(2);
  expect(retries[1].id).toBe(first?.id);
  expect(new Uint8Array(retries[1].psd as ArrayBuffer)).toEqual(new Uint8Array([1, 1]));
  await frame.send({ type: 'huandeng-paint:saved', id: first?.id, ok: true });
  expect(clean).toEqual(['A']);
  await frame.submit(
    () => clean.push('B'),
    () => {},
  );
  const second = frame.messages.at(-1);
  expect(second?.id).not.toBe(first?.id);
  await frame.send({ type: 'huandeng-paint:saved', id: first?.id, ok: true });
  expect(clean).toEqual(['A']);
  await frame.send({ type: 'huandeng-paint:saved', id: second?.id, ok: true });
  expect(clean).toEqual(['A', 'B']);
});

it('does not accept an uncorrelated acknowledgement and retains a failed operation for exact retry', async () => {
  const frame = await harness();
  let clean = 0;
  await frame.submit(
    () => clean++,
    () => {},
  );
  const first = frame.messages.at(-1);
  await frame.send({ type: 'huandeng-paint:saved', ok: true });
  expect(clean).toBe(0);
  await frame.send({ type: 'huandeng-paint:saved', id: first?.id, ok: false, error: 'Lost reply' });
  frame.edit();
  await frame.submit(
    () => (clean += 100),
    () => {},
  );
  expect(frame.messages.at(-1)?.id).toBe(first?.id);
  await frame.send({ type: 'huandeng-paint:saved', id: first?.id, ok: true });
  expect(clean).toBe(1);
});

const recoveryPSD = () => {
  const bytes = new ArrayBuffer(48);
  const header = new DataView(bytes);
  header.setUint32(0, 0x38425053);
  header.setUint16(4, 1);
  header.setUint16(12, 3);
  header.setUint32(14, 540);
  header.setUint32(18, 960);
  header.setUint16(22, 8);
  header.setUint16(24, 3);
  return bytes;
};

it('allows PSD recovery after a definitive rejected save without acknowledging it', async () => {
  const frame = await harness();
  let clean = 0;
  await frame.submit(
    () => clean++,
    () => {},
  );
  const first = frame.messages.at(-1);
  await frame.send({
    type: 'huandeng-paint:saved',
    id: first?.id,
    ok: false,
    rejected: true,
    error: 'REVISION_CONFLICT',
  });
  await frame.send({ type: 'huandeng-paint:validate-recovery', id: 42, psd: recoveryPSD() });
  expect(frame.messages.at(-1)).toEqual({
    type: 'huandeng-paint:recovery-validated',
    id: 42,
    error: undefined,
  });
  await frame.send({ type: 'huandeng-paint:saved', id: first?.id, ok: true });
  expect(clean).toBe(0);
});

it('returns an explicit recovery refusal while an ambiguous attempt remains unresolved', async () => {
  const frame = await harness();
  await frame.submit(
    () => {},
    () => {},
  );
  frame.timeout();
  await frame.send({ type: 'huandeng-paint:validate-recovery', id: 43, psd: recoveryPSD() });
  expect(frame.messages.at(-1)).toMatchObject({
    type: 'huandeng-paint:recovery-validated',
    id: 43,
    error: expect.stringContaining('previous save'),
  });
});

it('exports the current painting after a failure while preserving the older retry bytes', async () => {
  const frame = await harness();
  let clean = 0;
  await frame.submit(
    () => clean++,
    () => {},
  );
  const first = frame.messages.at(-1);
  frame.timeout();
  frame.edit();
  await frame.send({ type: 'huandeng-paint:snapshot', id: 44 });
  expect(frame.messages.at(-1)).toMatchObject({ type: 'huandeng-paint:snapshot-result', id: 44 });
  expect(new Uint8Array(frame.messages.at(-1)?.psd as ArrayBuffer)).toEqual(new Uint8Array([2, 1]));
  expect(clean).toBe(0);
  await frame.submit(
    () => (clean += 100),
    () => {},
  );
  expect(frame.messages.at(-1)?.id).toBe(first?.id);
  expect(new Uint8Array(frame.messages.at(-1)?.psd as ArrayBuffer)).toEqual(new Uint8Array([1, 1]));
  await frame.send({ type: 'huandeng-paint:saved', id: first?.id, ok: true });
  expect(clean).toBe(1);
});
