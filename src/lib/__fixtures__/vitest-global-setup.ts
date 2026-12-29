import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CACHE_ENV, ensureLookbookPageCache } from "./lookbook-page-cache.ts";

export default async function setup(): Promise<() => void> {
  const dir = mkdtempSync(join(tmpdir(), "closet-lookbook-pages-"));
  process.env[CACHE_ENV] = dir;
  const started = performance.now();
  await ensureLookbookPageCache(dir);
  console.log(`lookbook-page-cache globalSetup ${Math.round(performance.now() - started)} ms`);
  return () => {
    rmSync(dir, { recursive: true, force: true });
  };
}
