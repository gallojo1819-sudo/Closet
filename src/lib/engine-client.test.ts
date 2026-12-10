/**
 * A worker that dies on boot, rejects a job, or never answers still returns
 * the inline engine result.
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { runInEngine, useEngineWorkerFactoryForTests } from "./engine-client.ts";
import { runEngineJob, type EngineJob } from "./engine-jobs.ts";

const job: EngineJob = {
  kind: "pickDropIds",
  state: { garments: [], journal: [], drop: null, looks: [], thisWeek: [] },
  opts: { occasion: "streetwear" },
};

type Handler = (event: { data?: { id: number; ok: boolean; error?: string } }) => void;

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
});
