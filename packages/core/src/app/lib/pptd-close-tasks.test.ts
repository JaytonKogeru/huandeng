import { expect, it, vi } from 'vitest';
import { PptdCloseTasks } from './pptd-close-tasks';

it('reports pending producers synchronously, fences new work, and never cancels an accepted result', async () => {
  const tasks = new PptdCloseTasks();
  const seen: boolean[] = [];
  tasks.subscribe(() => seen.push(tasks.isBusy()));
  let resolve!: (value: string) => void;
  const work = tasks.run(
    () =>
      new Promise<string>((done) => {
        resolve = done;
      }),
  );
  expect(tasks.isBusy()).toBe(true);
  tasks.setClosing(true);
  const later = vi.fn();
  await expect(tasks.run(later)).rejects.toThrow('preparing to close');
  expect(later).not.toHaveBeenCalled();
  resolve('kept');
  await expect(work).resolves.toBe('kept');
  expect(tasks.isBusy()).toBe(false);
  expect(seen).toEqual([true, true, false]);
  tasks.setClosing(false);
  await expect(tasks.run(() => 'next')).resolves.toBe('next');
});

it('cleans up exceptions and counts independently owned tasks exactly once', async () => {
  const tasks = new PptdCloseTasks();
  const end = tasks.begin();
  await expect(
    tasks.run(() => {
      throw new Error('failed');
    }),
  ).rejects.toThrow('failed');
  expect(tasks.isBusy()).toBe(true);
  end();
  end();
  expect(tasks.isBusy()).toBe(false);
});

it('holds a produced auxiliary draft until the matching committed render, ignoring older commits', () => {
  const tasks = new PptdCloseTasks();
  tasks.awaitRender();
  const firstRender = tasks.renderGeneration();
  tasks.awaitRender();
  tasks.acknowledgeRender(firstRender);
  expect(tasks.isBusy()).toBe(true);
  tasks.acknowledgeRender(tasks.renderGeneration());
  expect(tasks.isBusy()).toBe(false);
});
