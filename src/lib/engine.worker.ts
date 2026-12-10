/**
 * Lookbook and Today engine off the main thread. IndexedDB is available here,
 * so saved rows are written from the same calls that used to run on the click.
 */
import { loadEngineCache } from "./engine-cache.ts";
import { runEngineJob, type EngineJob } from "./engine-jobs.ts";

const ready = typeof indexedDB === "undefined" ? Promise.resolve() : loadEngineCache();

const scope = globalThis as unknown as {
  addEventListener(type: "message", fn: (event: MessageEvent<{ id: number; job: EngineJob }>) => void): void;
  postMessage(data: unknown): void;
};

scope.addEventListener("message", (event) => {
  const { id, job } = event.data;
  void ready
    .then(() => {
      scope.postMessage({ id, started: true });
      return runEngineJob(job);
    })
    .then((result) => scope.postMessage({ id, ok: true, result }))
    .catch((err: unknown) => scope.postMessage({ id, ok: false, error: err instanceof Error ? err.message : "engine" }));
});
