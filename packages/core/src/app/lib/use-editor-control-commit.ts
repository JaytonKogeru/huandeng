import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/** A control receipt observes a committed React render, not merely scheduled state setters. */
export function useEditorControlCommit() {
  const [generation, setGeneration] = useState(0);
  const next = useRef(0);
  const waiting = useRef(
    new Map<
      number,
      {
        resolve: () => void;
        reject: (error: Error) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    >(),
  );
  const mounted = useRef(true);
  useLayoutEffect(() => {
    for (const [id, pending] of waiting.current) {
      if (id > generation) continue;
      clearTimeout(pending.timer);
      waiting.current.delete(id);
      pending.resolve();
    }
  }, [generation]);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const pending of waiting.current.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error('The Editor closed before committing the control result.'));
      }
      waiting.current.clear();
    };
  }, []);
  const commit = useCallback(
    () =>
      new Promise<void>((resolve, reject) => {
        if (!mounted.current) {
          reject(new Error('This Editor is no longer mounted.'));
          return;
        }
        const id = ++next.current;
        const timer = setTimeout(() => {
          waiting.current.delete(id);
          reject(new Error('The Editor did not commit the requested state in time.'));
        }, 10000);
        waiting.current.set(id, { resolve, reject, timer });
        setGeneration(id);
      }),
    [],
  );
  return { generation, commit };
}
