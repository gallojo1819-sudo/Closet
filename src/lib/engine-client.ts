/**
 * Posts an engine job to the module worker. No window (node tests, SSR) runs
 * the same job inline. A worker that fails or never starts falls back to that
 * same inline job. A job that has started is timed from then, so queue wait
 * does not kill a healthy worker.
 */
import { runEngineJob, type EngineJob } from "./engine-jobs.ts";

/** In-flight budget once the worker has started the job. The long row build gets more. */
export const ENGINE_JOB_TIMEOUT_MS: Record<EngineJob["kind"], number> = {
  pickDropIds: 60_000,
  dressWeek: 60_000,
  ideaRows: 60_000,
  warmCellBook: 60_000,
  buildWeek: 120_000,
  buildReshuffleRow: 120_000,
};

/** Only the first job after boot. A worker that never speaks is dead. */
export const ENGINE_BOOT_TIMEOUT_MS = 5_000;

type Port = {
  addEventListener(type: "message" | "error" | "messageerror", fn: (event: MessageEvent) => void): void;
  postMessage(data: unknown): void;
  terminate?: () => void;
};

type Slot = {
  job: EngineJob;
  watchdog: ReturnType<typeof setTimeout> | null;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

type Reply = { id: number; started?: boolean; ok?: boolean; result?: unknown };

let worker: Port | null | undefined;
let seq = 0;
let workerFactory: (() => Port) | null = null;
let heardFromWorker = false;
let bootWatch: ReturnType<typeof setTimeout> | null = null;
let bootMs = ENGINE_BOOT_TIMEOUT_MS;
let jobMsOverride: number | null = null;
const pending = new Map<number, Slot>();

function jobBudget(kind: EngineJob["kind"]): number {
  return jobMsOverride ?? ENGINE_JOB_TIMEOUT_MS[kind];
}

function clearSlot(slot: Slot): void {
  if (slot.watchdog) clearTimeout(slot.watchdog);
  slot.watchdog = null;
}

function clearBoot(): void {
  if (bootWatch) clearTimeout(bootWatch);
  bootWatch = null;
}

/** One check for a worker that has never spoken. Later jobs wait their turn with no timer. */
function armBootOnce(): void {
  if (heardFromWorker || bootWatch) return;
  bootWatch = setTimeout(() => killWorker(), bootMs);
}

function killWorker(): void {
  const dead = worker;
  worker = null;
  heardFromWorker = false;
  clearBoot();
  try {
    dead?.terminate?.();
  } catch {
    /* Already gone. */
  }
  const slots = [...pending.values()];
  pending.clear();
  for (const slot of slots) {
    clearSlot(slot);
    try {
      slot.resolve(runEngineJob(slot.job));
    } catch (err) {
      slot.reject(err instanceof Error ? err : new Error("engine"));
    }
  }
}

function onWorkerMessage(event: MessageEvent<Reply>): void {
  const data = event.data;
  const slot = pending.get(data?.id);
  if (!slot) return;
  if (data.started) {
    heardFromWorker = true;
    clearBoot();
    if (slot.watchdog) clearTimeout(slot.watchdog);
    slot.watchdog = setTimeout(() => killWorker(), jobBudget(slot.job.kind));
    return;
  }
  if (!data.ok) {
    killWorker();
    return;
  }
  heardFromWorker = true;
  clearBoot();
  pending.delete(data.id);
  clearSlot(slot);
  slot.resolve(data.result);
}

function browserWorker(): Port | null {
  if (worker !== undefined) return worker;
  if (!workerFactory && (typeof window === "undefined" || typeof Worker === "undefined")) return null;
  try {
    const next = workerFactory
      ? workerFactory()
      : new Worker(new URL("./engine.worker.ts", import.meta.url), { type: "module" });
    next.addEventListener("message", onWorkerMessage);
    next.addEventListener("error", () => killWorker());
    next.addEventListener("messageerror", () => killWorker());
    worker = next;
    heardFromWorker = false;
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
    const slot: Slot = { job, watchdog: null, resolve: (value) => resolve(value as T), reject };
    armBootOnce();
    pending.set(id, slot);
    try {
      w.postMessage({ id, job });
    } catch {
      pending.delete(id);
      clearSlot(slot);
      Promise.resolve()
        .then(inline)
        .then(resolve, reject);
    }
  });
}

/** Test hook. A number sets the boot timeout, the same as a worker that never speaks. */
export function useEngineWorkerFactoryForTests(
  factory: (() => Port) | null,
  opts?: number | { bootMs?: number; jobMs?: number },
): void {
  const next = typeof opts === "number" ? { bootMs: opts } : opts;
  bootMs = next?.bootMs ?? ENGINE_BOOT_TIMEOUT_MS;
  jobMsOverride = next?.jobMs ?? null;
  workerFactory = factory;
  worker = undefined;
  heardFromWorker = false;
  clearBoot();
  for (const slot of pending.values()) clearSlot(slot);
  pending.clear();
}
