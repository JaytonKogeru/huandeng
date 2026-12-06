import { bindMcpClient, discoverProjects } from './client';

type Target = { entry?: string; url?: string };
export interface McpProjectSelection {
  discover: typeof discoverProjects;
  select(target: Target): Promise<unknown>;
}

export function mcpProjects(initial: Target = {}) {
  let target = initial;
  let binding: ReturnType<typeof bindMcpClient> | undefined;
  let sequence = 0;
  const getClient = async () => {
    if (!target.entry && !target.url)
      throw new Error(
        'Select the intended Project with huandeng_projects_list and huandeng_project_select.',
      );
    if (!binding) {
      const requested = bindMcpClient(target).catch((error: unknown) => {
        if (binding === requested) binding = undefined;
        throw error;
      });
      binding = requested;
    }
    return (await binding)();
  };
  return {
    getClient,
    discover: discoverProjects,
    async select(selected: Target) {
      if (
        (!selected.entry && !selected.url) ||
        (selected.entry !== undefined && typeof selected.entry !== 'string') ||
        (selected.url !== undefined && typeof selected.url !== 'string')
      )
        throw new Error('Select an explicit Project entry or local URL.');
      const requested = ++sequence;
      const next = await bindMcpClient(selected);
      const client = await next();
      const snapshot = await client.session();
      if (requested !== sequence)
        throw new Error('A newer Project selection replaced this request.');
      target = { ...selected };
      binding = Promise.resolve(next);
      return {
        entry: snapshot.entry,
        deckId: snapshot.deckId,
        title: snapshot.title,
        writable: snapshot.writable,
        capabilities: snapshot.capabilities ?? [],
      };
    },
  };
}
