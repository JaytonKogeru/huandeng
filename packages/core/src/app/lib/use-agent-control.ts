import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { desktopCommandSchemas } from '../../pptd/desktop-command-contract';
import type {
  EditorControlCommand,
  EditorControlDelivery,
  EditorControlExecution,
  EditorControlState,
} from '../../pptd/editor-control-types';
import { sessionCapability } from './pptd-session';

export interface AgentControlOptions {
  api: string;
  clientId: string;
  deckId: string;
  getState: () => EditorControlState;
  execute: (command: EditorControlCommand) => Promise<unknown>;
  commands?: string[];
}

export async function executeEditorDelivery(
  delivery: EditorControlDelivery,
  options: Pick<AgentControlOptions, 'getState' | 'execute'>,
) {
  let afterAcknowledged: EditorControlExecution['afterAcknowledged'];
  let result: unknown = null;
  let error: { code: string; message: string } | undefined;
  try {
    const before = options.getState();
    for (const field of ['pageId', 'pageRevision'] as const) {
      if (
        delivery.expected &&
        Object.hasOwn(delivery.expected, field) &&
        delivery.expected[field] !== before[field]
      )
        throw Object.assign(new Error(`Editor ${field} changed before command execution.`), {
          code: 'REVISION_CONFLICT',
        });
    }
    const output = await options.execute(delivery.command);
    if (
      output &&
      typeof output === 'object' &&
      typeof (output as EditorControlExecution).afterAcknowledged === 'function'
    ) {
      const terminal = output as EditorControlExecution;
      result = terminal.result;
      afterAcknowledged = terminal.afterAcknowledged;
    } else result = output ?? null;
  } catch (issue) {
    const failure = issue as { code?: string; message?: string };
    error = {
      code: String(failure?.code ?? 'EDITOR_COMMAND_FAILED').slice(0, 100),
      message: String(failure?.message ?? issue).slice(0, 2000),
    };
  }
  return { result, state: options.getState(), ...(error ? { error } : {}), afterAcknowledged };
}

/** Registers the actual UI renderer; capture/export sessions never acquire this authority. */
export function useAgentControl(options: AgentControlOptions) {
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const [status, setStatus] = useState({ connected: false, error: null as string | null });
  const { api, clientId, deckId } = options;
  useEffect(() => {
    if (!api || !clientId || !deckId || typeof window === 'undefined') return;
    let stopped = false;
    let leaseId: string | undefined;
    const instanceId = crypto.randomUUID();
    const abort = new AbortController();
    let heartbeating = false;
    let ownerRole: string | undefined;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const sleep = (milliseconds: number) =>
      new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(timeout);
          timers.delete(timeout);
          abort.signal.removeEventListener('abort', finish);
          resolve();
        };
        const timeout = setTimeout(finish, milliseconds);
        timers.add(timeout);
        abort.signal.addEventListener('abort', finish, { once: true });
        if (abort.signal.aborted) finish();
      });
    const commandNames = () =>
      latest.current.commands ?? desktopCommandSchemas.map(({ type }) => type);
    const request = async <T>(
      endpoint: string,
      body?: unknown,
      signal: AbortSignal = abort.signal,
    ): Promise<T> => {
      const capability = await sessionCapability(api);
      ownerRole = capability.role;
      if (capability.role !== 'ui')
        throw new Error('Live Editor control is unavailable to a capture or export session.');
      const response = await fetch(`${api}${endpoint}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'content-type': 'application/json', 'x-huandeng-token': capability.token },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: 'no-store',
        redirect: 'error',
        signal,
      });
      const data = await response.json();
      if (!response.ok)
        throw Object.assign(new Error(data.message ?? 'Editor control unavailable.'), data);
      return data as T;
    };
    const register = async () => {
      const registration = await request<{ leaseId: string }>('/editor/register', {
        clientId,
        instanceId,
        deckId,
        commands: commandNames(),
        state: latest.current.getState(),
        ...(leaseId ? { leaseId } : {}),
      });
      leaseId = registration.leaseId;
      if (!stopped) setStatus({ connected: true, error: null });
    };
    const heartbeat = setInterval(() => {
      if (stopped || !leaseId || heartbeating) return;
      heartbeating = true;
      void request('/editor/heartbeat', {
        clientId,
        leaseId,
        commands: commandNames(),
        state: latest.current.getState(),
      })
        .catch(async () => {
          if (!stopped) await register();
        })
        .catch((error: unknown) => {
          if (!stopped) setStatus({ connected: false, error: String((error as Error).message) });
        })
        .finally(() => {
          heartbeating = false;
        });
    }, 5000);
    const disconnect = () => {
      if (!leaseId || ownerRole !== 'ui') return;
      void request('/editor/unregister', { clientId, leaseId }, AbortSignal.timeout(3000)).catch(
        () => {},
      );
    };
    void (async () => {
      let backoff = 250;
      while (!stopped) {
        try {
          await register();
          while (!stopped) {
            const delivery = await request<EditorControlDelivery | null>(
              `/editor/commands?clientId=${encodeURIComponent(clientId)}&leaseId=${encodeURIComponent(String(leaseId))}`,
            );
            if (stopped) break;
            if (!delivery) {
              await sleep(100);
              continue;
            }
            if (delivery.clientId !== clientId || delivery.deckId !== deckId)
              throw new Error('Editor delivery target mismatch.');
            const { afterAcknowledged, ...completion } = await executeEditorDelivery(delivery, {
              getState: () => latest.current.getState(),
              execute: (command) => latest.current.execute(command),
            });
            const body = {
              clientId,
              leaseId,
              requestId: delivery.requestId,
              deliveryId: delivery.deliveryId,
              ...completion,
            };
            // Retry the same acknowledgement only. Never execute a delivered command twice.
            let acknowledged = false;
            for (let attempt = 0; !stopped && attempt < 8; attempt++) {
              try {
                await request('/editor/results', body);
                acknowledged = true;
                break;
              } catch (error) {
                if (attempt === 7) throw error;
                await sleep(Math.min(250 * 2 ** attempt, 2000));
              }
            }
            if (acknowledged && !stopped) await afterAcknowledged?.();
            backoff = 250;
          }
        } catch (error) {
          if (stopped) break;
          setStatus({ connected: false, error: String((error as Error).message ?? error) });
          if (ownerRole && ownerRole !== 'ui') break;
          await sleep(backoff);
          backoff = Math.min(5000, backoff * 2);
        }
      }
      if (stopped) disconnect();
    })();
    return () => {
      stopped = true;
      clearInterval(heartbeat);
      abort.abort();
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      disconnect();
    };
  }, [api, clientId, deckId]);
  return { ...status, clientId };
}
