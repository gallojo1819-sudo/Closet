import { parentPort } from "node:worker_threads";
import { runPageJob, type PageJob } from "./lookbook-page-jobs.ts";

parentPort?.on("message", (msg: { id: number; job: PageJob }) => {
  try {
    const result = runPageJob(msg.job);
    parentPort?.postMessage({ id: msg.id, ok: true, result });
  } catch (error) {
    parentPort?.postMessage({ id: msg.id, ok: false, error: error instanceof Error ? error.stack ?? error.message : String(error) });
  }
});
