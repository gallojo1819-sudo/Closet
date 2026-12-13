import { useCallback, useEffect, useRef } from "react";

/** Save a field this long after the last key, or sooner on blur, close, or unmount. */
export const COMMIT_IDLE_MS = 400;

/**
 * One commit for a stretch of typing. Blur and unmount flush a pending value.
 * A second flush of the same string does not call commit again.
 */
export function useDebouncedCommit(commit: (value: string) => void, delay = COMMIT_IDLE_MS) {
  const commitRef = useRef(commit);
  commitRef.current = commit;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<string | null>(null);
  const sent = useRef<string | null>(null);

  const flush = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (pending.current === null) return;
    const value = pending.current;
    pending.current = null;
    if (sent.current === value) return;
    sent.current = value;
    commitRef.current(value);
  }, []);

  const cancel = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    pending.current = null;
  }, []);

  const adopt = useCallback(
    (value: string) => {
      cancel();
      sent.current = value;
    },
    [cancel],
  );

  const schedule = useCallback(
    (value: string) => {
      pending.current = value;
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        flush();
      }, delay);
    },
    [delay, flush],
  );

  useEffect(() => () => flush(), [flush]);

  return { schedule, flush, cancel, adopt };
}
