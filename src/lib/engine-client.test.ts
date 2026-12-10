/**
 * A worker that dies on boot, rejects a job, or never answers still returns
 * the inline engine result.
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { ENGINE_BOOT_TIMEOUT_MS, ENGINE_START_TIMEOUT_MS, runInEngine, useEngineWorkerFactoryForTests } from "./engine-client.ts";
import { runEngineJob, type EngineJob } from "./engine-jobs.ts";

const job: EngineJob = {
  kind: "pickDropIds",
  state: { garments: [], journal: [], drop: null, looks: [], thisWeek: [] },
  opts: { occasion: "streetwear" },
};

type Handler = (event: { data?: { id: number; ok?: boolean; started?: boolean; error?: string; result?: unknown } }) => void;

class FakeWorker {
  handlers: Record<string, Handler[]> = {};
  mode: "fail" | "silent";
  constructor(mode: "fail" | "silent") {
    this.mode = mode;
  }
  addEventListener(type: string, fn: Handler): void {
    (this.handlers[type] ??= []).push(fn);
  }
  postMessage(data: { id: number }): void {
    if (this.mode !== "fail") return;
    queueMicrotask(() => {
      for (const fn of this.handlers.message ?? []) fn({ data: { id: data.id, ok: false, error: "no" } });
    });
  }
  terminate(): void {}
}

afterEach(() => {
  useEngineWorkerFactoryForTests(null);
});

describe("engine worker fallback", () => {
  it("a worker that throws on boot runs the job inline", async () => {
    useEngineWorkerFactoryForTests(() => {
      throw new Error("boot");
    });
    const result = await runInEngine(job);
    assert.deepEqual(result, runEngineJob(job));
  });

  it("an ok:false reply runs the job inline", async () => {
    useEngineWorkerFactoryForTests(() => new FakeWorker("fail") as never);
    const result = await runInEngine(job);
    assert.deepEqual(result, runEngineJob(job));
  });

  it("a worker that never replies runs the job inline", async () => {
    useEngineWorkerFactoryForTests(() => new FakeWorker("silent") as never, 20);
    const result = await runInEngine(job);
    assert.deepEqual(result, runEngineJob(job));
  });

  it("a job that starts and then goes quiet falls back", async () => {
    useEngineWorkerFactoryForTests(() => new StartedThenSilent() as never, { jobMs: 20, bootMs: 5_000 });
    const result = await runInEngine(job);
    assert.deepEqual(result, runEngineJob(job));
  });

  it("a slow healthy queue is not killed and does not fall back", async () => {
    const worker = new SerialWorker();
    useEngineWorkerFactoryForTests(() => worker as never, { jobMs: 70, bootMs: 5_000 });
    const results = await Promise.all([runInEngine(job), runInEngine(job), runInEngine(job)]);
    assert.deepEqual(
      results.map((row) => (row as { via?: string }).via),
      ["worker", "worker", "worker"],
    );
    assert.equal(worker.killed, false);
  });

  it("a job waiting behind a running one has no start clock", async () => {
    const worker = new SerialWorker();
    useEngineWorkerFactoryForTests(() => worker as never, { jobMs: 500, startMs: 25, bootMs: 5_000 });
    const results = await Promise.all([runInEngine(job), runInEngine(job), runInEngine(job)]);
    assert.deepEqual(
      results.map((row) => (row as { via?: string }).via),
      ["worker", "worker", "worker"],
    );
    assert.equal(worker.killed, false);
  });

  it("a worker that goes silent after a job falls back on the next one", { timeout: 2_000 }, async () => {
    const worker = new AnswersOnce();
    useEngineWorkerFactoryForTests(() => worker as never, { startMs: 30, bootMs: 5_000, jobMs: 5_000 });
    const first = await runInEngine(job);
    assert.equal((first as { via?: string }).via, "worker");
    const second = await runInEngine(job);
    assert.deepEqual(second, runEngineJob(job));
    assert.equal(worker.killed, true);
  });

  it("a boot slower than 5s still uses the worker", { timeout: 15_000 }, async () => {
    assert.equal(ENGINE_BOOT_TIMEOUT_MS, 20_000);
    assert.equal(ENGINE_START_TIMEOUT_MS, 20_000);
    const worker = new SlowBoot(6_000);
    useEngineWorkerFactoryForTests(() => worker as never);
    const result = await runInEngine(job);
    assert.equal((result as { via?: string }).via, "worker");
    assert.equal(worker.killed, false);
  });
});

class StartedThenSilent {
  handlers: Record<string, Handler[]> = {};
  addEventListener(type: string, fn: Handler): void {
    (this.handlers[type] ??= []).push(fn);
  }
  postMessage(data: { id: number }): void {
    queueMicrotask(() => {
      for (const fn of this.handlers.message ?? []) fn({ data: { id: data.id, started: true } });
    });
  }
  terminate(): void {}
}

/** Three jobs, 40ms of work each, one at a time. A 70ms watchdog from post would fire while a later job is still queued. */
class SerialWorker {
  handlers: Record<string, Handler[]> = {};
  queue: { id: number }[] = [];
  busy = false;
  killed = false;
  addEventListener(type: string, fn: Handler): void {
    (this.handlers[type] ??= []).push(fn);
  }
  postMessage(data: { id: number }): void {
    this.queue.push(data);
    this.pump();
  }
  pump(): void {
    if (this.busy || !this.queue.length || this.killed) return;
    this.busy = true;
    const data = this.queue.shift();
    if (!data) return;
    queueMicrotask(() => {
      for (const fn of this.handlers.message ?? []) fn({ data: { id: data.id, started: true } });
      setTimeout(() => {
        if (this.killed) return;
        for (const fn of this.handlers.message ?? []) fn({ data: { id: data.id, ok: true, result: { via: "worker" } } });
        this.busy = false;
        this.pump();
      }, 40);
    });
  }
  terminate(): void {
    this.killed = true;
  }
}

/** First job answers. The next post is silence, as if the worker died while idle. */
class AnswersOnce {
  handlers: Record<string, Handler[]> = {};
  seen = 0;
  killed = false;
  addEventListener(type: string, fn: Handler): void {
    (this.handlers[type] ??= []).push(fn);
  }
  postMessage(data: { id: number }): void {
    this.seen += 1;
    if (this.seen !== 1) return;
    queueMicrotask(() => {
      if (this.killed) return;
      for (const fn of this.handlers.message ?? []) fn({ data: { id: data.id, started: true } });
      for (const fn of this.handlers.message ?? []) fn({ data: { id: data.id, ok: true, result: { via: "worker" } } });
    });
  }
  terminate(): void {
    this.killed = true;
  }
}

/** Speaks only after a delay longer than the old 5s boot check. */
class SlowBoot {
  handlers: Record<string, Handler[]> = {};
  killed = false;
  delay: number;
  constructor(delay: number) {
    this.delay = delay;
  }
  addEventListener(type: string, fn: Handler): void {
    (this.handlers[type] ??= []).push(fn);
  }
  postMessage(data: { id: number }): void {
    setTimeout(() => {
      if (this.killed) return;
      for (const fn of this.handlers.message ?? []) fn({ data: { id: data.id, started: true } });
      for (const fn of this.handlers.message ?? []) fn({ data: { id: data.id, ok: true, result: { via: "worker" } } });
    }, this.delay);
  }
  terminate(): void {
    this.killed = true;
  }
}
