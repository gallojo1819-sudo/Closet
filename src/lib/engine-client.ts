/**
 * Posts an engine job to the module worker. No window (node tests, SSR) runs
 * the same job inline. A worker that cannot be built does too, so a page still dresses.
 */
import { runEngineJob, type EngineJob } from "./engine-jobs.ts";

let worker: Worker | null | undefined;
let seq = 0;
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();

function browserWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") return null;
  if (worker !== undefined) return worker;
  try {
    const next = new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    next.addEventListener("message", (event: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
      const slot = pending.get(event.data.id);
      if (!slot) return;
      pending.delete(event.data.id);
      if (event.data.ok) slot.resolve(event.data.result);
      else slot.reject(new Error(event.data.error ?? "engine"));
    });
    next.addEventListener("error", () => {
      worker = null;
    });
    worker = next;
  } catch {
    worker = null;
  }
  return worker;
}

export function runInEngine<T>(job: EngineJob): Promise<T> {
  const inline = () => runEngineJob(job) as T;
  const w = browserWorker();
  if (!w) return Promise.resolve(inline());
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, {
      resolve: (value) => resolve(value as T),
      reject,
    });
    try {
      w.postMessage({ id, job });
    } catch {
      pending.delete(id);
      resolve(inline());
    }
  });
}
