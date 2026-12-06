import { type RefObject, useEffect, useRef, useState } from 'react';

/** Drain key repeats only against the geometry from the most recently accepted sheet. */
export function useCutSteps<T>(
  paused: boolean,
  saving: RefObject<boolean>,
  write: (steps: T[]) => Promise<boolean>,
) {
  const pending = useRef<T[]>([]);
  const running = useRef(false);
  const [wake, setWake] = useState(0);
  useEffect(() => {
    // Another handle may have started a write in this same render, before paused updates.
    if (!wake || paused || saving.current || running.current || !pending.current.length) return;
    running.current = true;
    void write(pending.current.splice(0))
      .then((saved) => {
        if (!saved) pending.current.length = 0;
      })
      .finally(() => {
        running.current = false;
        if (pending.current.length) setWake((value) => value + 1);
      });
  }, [paused, saving, wake, write]);
  return (step: T) => {
    pending.current.push(step);
    if (pending.current.length === 1) setWake((value) => value + 1);
  };
}
