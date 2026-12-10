/**
 * The saved engine key follows the engine sources. A one-character change to
 * ideas.ts misses. A route file is not part of the hash, and the build no
 * longer keys the cache on the deploy SHA.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { engineKey, engineVersionFrom } from "./engine-store.ts";
import { ENGINE_SOURCE_PATHS, hashEngineSources } from "./engine-version.ts";

const root = new URL("../../", import.meta.url);

function load(): { path: string; text: string }[] {
  return ENGINE_SOURCE_PATHS.map((path) => ({
    path,
    text: readFileSync(new URL(path, root), "utf8"),
  }));
}

describe("engine source hash", () => {
  it("covers the engine files and nothing outside them", () => {
    const detectors = readdirSync(new URL("src/lib/detectors/", root))
      .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .map((name) => `src/lib/detectors/${name}`);
    for (const path of detectors) assert.ok(ENGINE_SOURCE_PATHS.includes(path as (typeof ENGINE_SOURCE_PATHS)[number]), path);
    assert.ok(ENGINE_SOURCE_PATHS.includes("src/lib/detectors/ideas.ts"));
    assert.ok(ENGINE_SOURCE_PATHS.includes("src/lib/rotation.ts"));
    assert.ok(ENGINE_SOURCE_PATHS.includes("src/lib/style.ts"));
    assert.ok(ENGINE_SOURCE_PATHS.includes("src/lib/style-family.ts"));
    assert.equal(ENGINE_SOURCE_PATHS.some((path) => path.includes("routes/")), false);
    assert.equal(ENGINE_SOURCE_PATHS.some((path) => path.endsWith(".test.ts")), false);
  });

  it("a change to an engine file misses, and the key is not a git sha", () => {
    const files = load();
    const hash = hashEngineSources(files);
    const tweaked = files.map((file) =>
      file.path.endsWith("ideas.ts") ? { ...file, text: `${file.text}\n// cache-bust` } : file,
    );
    const next = hashEngineSources(tweaked);
    assert.notEqual(next, hash);
    const untouched = hashEngineSources(files.map((file) => ({ ...file })));
    assert.equal(untouched, hash);
    const version = engineVersionFrom(hash);
    const other = engineVersionFrom(next);
    const key = engineKey("week", ["streetwear"], version);
    const missed = engineKey("week", ["streetwear"], other);
    assert.notEqual(key, missed);
    assert.equal(key.includes(`:${version}:`), true);
    assert.equal(missed.includes(`:${version}:`), false);
    const vite = readFileSync(new URL("vite.config.ts", root), "utf8");
    assert.match(vite, /hashEngineSources/);
    assert.equal(vite.includes("VERCEL_GIT_COMMIT_SHA"), false);
  });
});
