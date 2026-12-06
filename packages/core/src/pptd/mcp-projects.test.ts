import { beforeEach, expect, it, vi } from 'vitest';

const bind = vi.hoisted(() => vi.fn());
vi.mock('./client', () => ({ bindMcpClient: bind, discoverProjects: vi.fn() }));

import { mcpProjects } from './mcp-projects';

beforeEach(() => bind.mockReset());

it('does not clear a newer selection when an older initial binding rejects', async () => {
  let rejectOld!: (error: Error) => void;
  const old = new Promise((_, reject) => {
    rejectOld = reject;
  });
  const client = {
    session: vi.fn().mockResolvedValue({ entry: 'new', deckId: 'new', writable: true }),
  };
  const resolver = vi.fn().mockResolvedValue(client);
  bind.mockReturnValueOnce(old).mockResolvedValueOnce(resolver);
  const projects = mcpProjects({ entry: 'old' });
  const pending = projects.getClient();
  const failed = expect(pending).rejects.toThrow('old binding failed');
  await projects.select({ entry: 'new' });
  rejectOld(new Error('old binding failed'));
  await failed;
  expect(await projects.getClient()).toBe(client);
  expect(bind).toHaveBeenCalledTimes(2);
});
