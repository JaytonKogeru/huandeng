import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

const source = readFileSync(new URL('../../../../paint/paint-frame.js', import.meta.url), 'utf8');
const origin = 'http://localhost';
const open = 'huandeng-paint:open';

async function start(names: string[], newLayerName?: unknown) {
  const project = {
    width: 960,
    height: 540,
    layers: names.map((name) => ({ name, untouched: true })),
  };
  const messages: { type: string; error?: string }[] = [];
  const parent = { postMessage: (message: (typeof messages)[number]) => messages.push(message) };
  let incoming: (event: { data: unknown; origin: string; source: unknown }) => Promise<void> =
    async () => {
      throw new Error('Expected message listener');
    };
  let opened: typeof project | undefined;
  const status = { textContent: '', hidden: false };
  const window = {
    parent,
    location: { origin },
    addEventListener: (_: string, listener: typeof incoming) => {
      incoming = listener;
    },
    Klecks: class {
      readPSD() {
        return project;
      }
      openProject(value: typeof project) {
        opened = value;
      }
    },
  };
  runInNewContext(source, { window, ArrayBuffer, URL, document: { getElementById: () => status } });
  await incoming({
    origin,
    source: parent,
    data: { type: open, width: 960, height: 540, psd: new ArrayBuffer(1), newLayerName },
  });
  return { opened, status, messages, incoming, parent, project };
}

it('appends a unique active-candidate transparent layer while retaining previous editable layers', async () => {
  const { opened } = await start(['Human linework', 'AI continuation'], 'AI continuation');
  expect(opened?.layers).toEqual([
    { name: 'Human linework', untouched: true },
    { name: 'AI continuation', untouched: true },
    {
      name: 'AI continuation (2)',
      isVisible: true,
      opacity: 1,
      mixModeStr: 'source-over',
      image: { fill: 'transparent' },
    },
  ]);
});

it('refuses continuation at the Klecks layer limit, while normal reopen remains available', async () => {
  const names = Array.from({ length: 16 }, (_, index) => `Layer ${index}`);
  const continuation = await start(names, 'AI continuation');
  expect(continuation.opened).toBeUndefined();
  expect(continuation.messages.at(-1)).toMatchObject({
    type: 'huandeng-paint:open-error',
    error: expect.stringContaining('16 layers'),
  });
  expect((await start(names)).opened?.layers.map((layer) => layer.name)).toEqual(names);
});

it('rejects invalid layer names without opening or changing the original', async () => {
  const invalid = await start(['Human linework'], ' '.repeat(3));
  expect(invalid.opened).toBeUndefined();
  expect(invalid.messages.at(-1)?.type).toBe('huandeng-paint:open-error');
});

it('checks a PSD against the current canvas without replacing the open painting or saving', async () => {
  const frame = await start(['Existing brush layer']);
  const psd = new ArrayBuffer(48);
  const view = new DataView(psd);
  view.setUint32(0, 0x38425053);
  view.setUint16(4, 1);
  view.setUint16(12, 3);
  view.setUint32(14, 540);
  view.setUint32(18, 960);
  view.setUint16(22, 8);
  view.setUint16(24, 3);
  const data = { type: 'huandeng-paint:validate-recovery', id: 3, psd };
  const count = frame.messages.length;
  await frame.incoming({ origin, source: {}, data });
  expect(frame.messages).toHaveLength(count);
  await frame.incoming({ origin, source: frame.parent, data });
  expect(frame.messages.at(-1)).toEqual({
    type: 'huandeng-paint:recovery-validated',
    id: 3,
    error: undefined,
  });
  view.setUint32(18, 100);
  await frame.incoming({ origin, source: frame.parent, data: { ...data, id: 4 } });
  expect(frame.messages.at(-1)).toMatchObject({
    id: 4,
    error: expect.stringContaining('dimensions'),
  });
  view.setUint32(18, 960);
  view.setUint16(4, 2);
  await frame.incoming({ origin, source: frame.parent, data: { ...data, id: 5 } });
  expect(frame.messages.at(-1)).toMatchObject({
    id: 5,
    error: expect.stringContaining('8-bit RGB'),
  });
  expect(frame.opened?.layers.map((layer) => layer.name)).toEqual(['Existing brush layer']);
  expect(frame.messages.some((message) => message.type === 'huandeng-paint:save')).toBe(false);
});
