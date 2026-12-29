/**
 * Disk cache of Lookbook page builds. Vitest globalSetup fills it once per run;
 * each heavy test file then reads its suite. A missing cache (a lone file run)
 * builds on demand behind a lock so two files do not stampede.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { allPageJobs, jobKey, type PageJob } from "./lookbook-page-jobs.ts";

export const CACHE_ENV = "CLOSET_LOOKBOOK_PAGE_CACHE";

const WORKER_URL = new URL("./lookbook-page-worker.ts", import.meta.url);

type CacheFile = { jobs: Record<string, unknown> };

function cachePath(dir: string): string {
  return join(dir, "lookbook-pages.json");
}

function lockPath(dir: string): string {
  return join(dir, "lookbook-pages.lock");
}

export function defaultCacheDir(): string {
  return process.env[CACHE_ENV] || join(tmpdir(), "closet-lookbook-pages");
}

function readCache(dir: string): CacheFile | null {
  const path = cachePath(dir);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8")) as CacheFile;
}

function writeCache(dir: string, jobs: Record<string, unknown>): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(cachePath(dir), JSON.stringify({ jobs } satisfies CacheFile));
}

function spawnWorker(): Worker {
  return new Worker(fileURLToPath(WORKER_URL), {
    execArgv: ["--experimental-strip-types"],
  });
}

function runOnWorker(worker: Worker, job: PageJob, id: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const onMessage = (msg: { id: number; ok: boolean; result?: unknown; error?: string }) => {
      if (msg.id !== id) return;
      worker.off("message", onMessage);
      worker.off("error", onError);
      if (msg.ok) resolve(msg.result);
      else reject(new Error(msg.error ?? "lookbook page worker failed"));
    };
    const onError = (error: Error) => {
      worker.off("message", onMessage);
      worker.off("error", onError);
      reject(error);
    };
    worker.on("message", onMessage);
    worker.on("error", onError);
    worker.postMessage({ id, job });
  });
}

async function runPool(jobs: PageJob[]): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const width = Math.max(1, Math.min(jobs.length, cpus().length));
  let next = 0;
  let seq = 0;
  async function slot(): Promise<void> {
    const worker = spawnWorker();
    try {
      while (next < jobs.length) {
        const index = next;
        next += 1;
        const job = jobs[index]!;
        const started = performance.now();
        seq += 1;
        out[jobKey(job)] = await runOnWorker(worker, job, seq);
        console.log(`lookbook-page-cache ${jobKey(job)} ${Math.round(performance.now() - started)} ms`);
      }
    } finally {
      await worker.terminate();
    }
  }
  await Promise.all(Array.from({ length: width }, () => slot()));
  return out;
}

async function waitForCache(dir: string, timeoutMs: number): Promise<CacheFile> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const hit = readCache(dir);
    if (hit) return hit;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`lookbook page cache did not appear in ${dir}`);
}

export async function ensureLookbookPageCache(dir = defaultCacheDir()): Promise<CacheFile> {
  mkdirSync(dir, { recursive: true });
  const existing = readCache(dir);
  if (existing) return existing;
  const lock = lockPath(dir);
  try {
    writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch {
    return waitForCache(dir, 45 * 60_000);
  }
  try {
    const again = readCache(dir);
    if (again) return again;
    const started = performance.now();
    const jobs = await runPool(allPageJobs());
    writeCache(dir, jobs);
    console.log(`lookbook-page-cache built ${Object.keys(jobs).length} jobs in ${Math.round(performance.now() - started)} ms`);
    return { jobs };
  } finally {
    rmSync(lock, { force: true });
  }
}

export async function loadPageJob<T>(job: PageJob): Promise<T> {
  const cache = await ensureLookbookPageCache();
  const key = jobKey(job);
  const hit = cache.jobs[key];
  if (hit === undefined) throw new Error(`lookbook page cache missing ${key}`);
  return hit as T;
}

export async function loadSuiteJobs<T>(match: (key: string) => boolean): Promise<Record<string, T>> {
  const cache = await ensureLookbookPageCache();
  const out: Record<string, T> = {};
  for (const [key, value] of Object.entries(cache.jobs)) {
    if (match(key)) out[key] = value as T;
  }
  return out;
}
