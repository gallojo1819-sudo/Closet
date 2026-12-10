/**
 * Posts an engine job to the module worker. No window (node tests, SSR) runs
 * the same job inline. A worker that fails, rejects, or goes quiet falls back
 * to that same inline job, so a page still dresses.
 */
import { runEngineJob, type EngineJob } from "./engine-jobs.ts";

export const ENGINE_JOB_TIMEOUT_MS = 20_000;

type Port = {
  addEventListener(type: "message" | "error" | "messageerror", fn: (event: MessageEvent) => void): void;
  postMessage(data: unknown): void;
  terminate?: () => void;
};

type Slot = {
  job: EngineJob;
  timer: ReturnType<typeof setTimeout>;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

let worker: Port | null | undefined;
let seq = 0;
let timeoutMs = ENGINE_JOB_TIMEOUT_MS;
let workerFactory: (() => Port) | null = null;
const pending = new Map<number, Slot>();

function killWorker(): void {
  const dead = worker;
  worker = null;
  try {
    dead?.terminate?.();
  } catch {
    /* Already gone. */
  }
  const slots = [...pending.values()];
  pending.clear();
  for (const slot of slots) {
    clearTimeout(slot.timer);
    try {
      slot.resolve(runEngineJob(slot.job));
    } catch (err) {
      slot.reject(err instanceof Error ? err : new Error("engine"));
    }
  }
}

function browserWorker(): Port | null {
  if (worker !== undefined) return worker;
  if (!workerFactory && (typeof window === "undefined" || typeof Worker === "undefined")) return null;
  try {
    const next = workerFactory
      ? workerFactory()
      : new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    next.addEventListener("message", (event: MessageEvent<{ id: number; ok: boolean; result?: unknown }>) => {
      const slot = pending.get(event.data?.id);
      if (!slot) return;
      if (!event.data.ok) {
        killWorker();
        return;
      }
      pending.delete(event.data.id);
      clearTimeout(slot.timer);
      slot.resolve(event.data.result);
    });
    next.addEventListener("error", () => killWorker());
    next.addEventListener("messageerror", () => killWorker());
    worker = next;
  } catch {
    worker = null;
  }
  return worker;
}

export function runInEngine<T>(job: EngineJob): Promise<T> {
  const inline = () => runEngineJob(job) as T;
  const w = browserWorker();
  if (!w) return Promise.resolve().then(inline);
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => killWorker(), timeoutMs);
    pending.set(id, {
      job,
      timer,
      resolve: (value) => resolve(value as T),
      reject,
    });
    try {
      w.postMessage({ id, job });
    } catch {
      pending.delete(id);
      clearTimeout(timer);
      Promise.resolve()
        .then(inline)
        .then(resolve, reject);
    }
  });
}

/** Test hook. A throwing factory is a worker that dies on boot. */
export function useEngineWorkerFactoryForTests(factory: (() => Port) | null, ms = ENGINE_JOB_TIMEOUT_MS): void {
  timeoutMs = ms;
  workerFactory = factory;
  worker = undefined;
  for (const slot of pending.values()) clearTimeout(slot.timer);
  pending.clear();
}
