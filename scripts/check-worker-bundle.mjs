/**
 * Boot every built worker and refuse a bundle that still carries the server runtime.
 * The engine worker must answer one pick with the same ids as an inline call.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Worker } from "node:worker_threads";

const root = new URL("..", import.meta.url).pathname;
const assets = join(root, ".vercel/output/static/assets");
const files = readdirSync(assets).filter((name) => name.includes(".worker-") && name.endsWith(".js"));
if (!files.length) {
  console.error("no built worker chunks in .vercel/output/static/assets");
  process.exit(1);
}

function boot(file) {
  const source = readFileSync(join(assets, file), "utf8");
  if (source.includes("AsyncLocalStorage") || source.includes("tanstack-start")) {
    throw new Error(`${file} still contains the server runtime`);
  }
  const code = `
    const { parentPort } = require("node:worker_threads");
    globalThis.self = globalThis;
    const listeners = {};
    globalThis.addEventListener = (type, fn) => { (listeners[type] ||= []).push(fn); };
    globalThis.removeEventListener = () => {};
    globalThis.postMessage = (data) => parentPort.postMessage(data);
    parentPort.on("message", (data) => {
      for (const fn of listeners.message || []) fn({ data });
    });
    ${source}
  `;
  return new Worker(code, { eval: true });
}

const expected = spawnSync(
  process.execPath,
  [
    "--experimental-strip-types",
    "--input-type=module",
    "-e",
    `
      import { readFileSync } from "node:fs";
      import { pickDropIds } from "./src/lib/drop-pick.ts";
      const garments = JSON.parse(readFileSync(new URL("./src/lib/__fixtures__/lookbook-closet-2026-11-14.json", import.meta.url), "utf8"));
      const weather = { f: 44.4, label: "Cool", code: 1, measured: true, highF: 44.4 };
      const state = { garments, journal: [], thisWeek: [], drop: null, looks: [] };
      const result = pickDropIds(state, { weather, occasion: "streetwear" });
      process.stdout.write(JSON.stringify(result.ids));
    `,
  ],
  { cwd: root, encoding: "utf8" },
);
if (expected.status !== 0) {
  console.error(expected.stderr);
  process.exit(1);
}
const inlineIds = expected.stdout.trim();

let engineFile = "";
for (const file of files) {
  const source = readFileSync(join(assets, file), "utf8");
  if (source.includes("pickDropIds") || source.includes("dressWeek")) engineFile = file;
  const worker = boot(file);
  const booted = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve("up"), 500);
    worker.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    worker.once("exit", (code) => {
      clearTimeout(timer);
      if (code) reject(new Error(`${file} exited ${code}`));
    });
  }).finally(() => worker.terminate());
  if (booted !== "up") throw new Error(`${file} did not boot`);
  console.log(`booted ${file}`);
}

if (!engineFile) {
  console.error("no engine worker chunk");
  process.exit(1);
}

const engine = boot(engineFile);
const reply = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("engine worker timed out")), 20_000);
  engine.on("message", (data) => {
    if (data?.started) return;
    clearTimeout(timer);
    resolve(data);
  });
  engine.once("error", (err) => {
    clearTimeout(timer);
    reject(err);
  });
  const garments = JSON.parse(readFileSync(join(root, "src/lib/__fixtures__/lookbook-closet-2026-11-14.json"), "utf8"));
  engine.postMessage({
    id: 1,
    job: {
      kind: "pickDropIds",
      state: {
        garments,
        journal: [],
        thisWeek: [],
        drop: null,
        looks: [],
      },
      opts: { weather: { f: 44.4, label: "Cool", code: 1, measured: true, highF: 44.4 }, occasion: "streetwear" },
    },
  });
});
engine.terminate();
const workerIds = JSON.stringify(reply.result?.ids ?? reply);
if (!reply.ok || workerIds !== inlineIds) {
  console.error("worker ids", workerIds);
  console.error("inline ids", inlineIds);
  process.exit(1);
}
console.log(`engine job matches inline ids ${inlineIds}`);
