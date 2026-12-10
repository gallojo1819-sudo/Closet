/**
 * The saved engine key follows every file the worker imports. A one-character
 * change to any of them misses. A route file is not part of the hash.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { engineKey, engineVersionFrom } from "./engine-store.ts";
import { engineSourceClosure, hashEngineSources, importSpecifiers, resolveEngineSpecifier } from "./engine-version.ts";

const root = new URL("../../", import.meta.url);
const rootPath = root.pathname;

function load(paths: readonly string[]): { path: string; text: string }[] {
  return paths.map((path) => ({ path, text: readFileSync(new URL(path, root), "utf8") }));
}

describe("engine source hash", () => {
  it("covers the engine import graph, including rule JSON, and nothing outside it", () => {
    const files = engineSourceClosure(rootPath);
    assert.ok(files.length >= 60, `closure has ${files.length} files`);
    for (const path of [
      "src/lib/stylist/matrix.ts",
      "src/lib/lookbook.ts",
      "src/lib/garment-read.ts",
      "src/lib/stylist/legal.ts",
      "src/lib/detectors/library.json",
      "src/lib/weather-core.ts",
      "src/lib/engine.worker.ts",
      "src/lib/engine-cache.ts",
    ]) {
      assert.ok(files.includes(path), path);
    }
    assert.equal(files.includes("src/lib/weather.ts"), false);
    assert.equal(files.some((path) => path.includes("routes/")), false);
    assert.equal(files.some((path) => path.endsWith(".test.ts")), false);
    const set = new Set(files);
    for (const file of files) {
      if (!file.endsWith(".ts") && !file.endsWith(".tsx")) continue;
      const text = readFileSync(new URL(file, root), "utf8");
      for (const spec of importSpecifiers(text)) {
        const next = resolveEngineSpecifier(rootPath, file, spec);
        if (!next) continue;
        assert.ok(set.has(next), `${file} imports ${next}, which is missing from the hash`);
      }
    }
  });

  it("a change to any engine file misses, and a route change does not", () => {
    const paths = engineSourceClosure(rootPath);
    const files = load(paths);
    const hash = hashEngineSources(files);
    for (const path of paths) {
      const tweaked = files.map((file) => (file.path === path ? { ...file, text: `${file.text}\n ` } : file));
      assert.notEqual(hashEngineSources(tweaked), hash, path);
    }
    assert.equal(hashEngineSources(files), hash);
    assert.equal(paths.includes("src/routes/lookbook.tsx"), false);
    const version = engineVersionFrom(hash);
    const other = engineVersionFrom(hashEngineSources(files.map((file, i) => (i === 0 ? { ...file, text: `${file.text}\n ` } : file))));
    assert.notEqual(engineKey("week", ["streetwear"], version), engineKey("week", ["streetwear"], other));
    const vite = readFileSync(new URL("vite.config.ts", root), "utf8");
    assert.match(vite, /engineSourceClosure/);
    assert.equal(vite.includes("VERCEL_GIT_COMMIT_SHA"), false);
  });
});
