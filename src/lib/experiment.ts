/**
 * Experiment mode: a device-only switch. Off by default. Never closet.v6,
 * closet_meta or closet-images, and never synced.
 */
import { useSyncExternalStore } from "react";

export const EXPERIMENT_KEY = "closet.experiment.v1";

export { EXPERIMENT_BOOK_QUOTA, EXPERIMENT_SOFT_IDS } from "./experiment-mix.ts";

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function storage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Default false. False on the server or when storage throws. */
export function readExperiment(): boolean {
  const store = storage();
  if (!store) return false;
  try {
    return store.getItem(EXPERIMENT_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeExperiment(on: boolean): void {
  const store = storage();
  if (store) {
    try {
      if (on) store.setItem(EXPERIMENT_KEY, "1");
      else store.removeItem(EXPERIMENT_KEY);
    } catch {
      /* memory only for this read; the hook still notifies */
    }
  }
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Today and Lookbook share one value. */
export function useExperiment(): boolean {
  return useSyncExternalStore(subscribe, readExperiment, () => false);
}
