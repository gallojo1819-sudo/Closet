/**
 * Saved engine rows are keyed by a hash of every file the engine worker
 * actually imports, including rule JSON. A deploy that does not touch those
 * files keeps the cache. Routes, components and tests are not part of it.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

const FROM_RE = /(?:from|import)\s*(?:\(\s*)?["']([^"']+)["']/g;

/** 53-bit string hash (cyrb53), the same mix engine-store uses for row keys. */
function hash53(s: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/**
 * Stable hash of the engine sources. Paths are sorted, so the order of `files`
 * does not matter. Two texts that differ by one character hash apart.
 */
export function hashEngineSources(files: readonly { path: string; text: string }[]): string {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const body = sorted.map((file) => `${file.path}\n${file.text}`).join("\n\0\n");
  return `${hash53(body, 1)}${hash53(body, 2)}`;
}

/** Import specifiers in a source file, including JSON. */
export function importSpecifiers(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(FROM_RE)) {
    const spec = match[1];
    if (spec) out.push(spec);
  }
  return out;
}

function asPosix(path: string): string {
  return path.split("\\").join("/");
}

/** Resolve a relative or `@/` specifier to a repo path, or null for a package. */
export function resolveEngineSpecifier(root: string, fromFile: string, spec: string): string | null {
  if (!spec.startsWith(".") && !spec.startsWith("@/")) return null;
  const base = spec.startsWith("@/")
    ? join(root, "src", spec.slice(2))
    : join(root, dirname(fromFile), spec);
  const candidates = spec.match(/\.(ts|tsx|json|mjs|js)$/)
    ? [base]
    : [`${base}.ts`, `${base}.tsx`, `${base}.json`, join(base, "index.ts"), join(base, "index.tsx")];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const rel = asPosix(normalize(candidate.slice(root.length)).replace(/^\//, ""));
    if (rel.endsWith(".test.ts") || rel.endsWith(".test.tsx")) return null;
    return rel;
  }
  return null;
}

/**
 * Every engine file reached from `entry`, plus the JSON those files import.
 * Tests are left out. The walk is the list the build hashes.
 */
export function engineSourceClosure(root: string, entry = "src/lib/engine.worker.ts"): string[] {
  const seen = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const rel = queue.pop();
    if (!rel || seen.has(rel)) continue;
    if (rel.endsWith(".test.ts") || rel.endsWith(".test.tsx")) continue;
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    seen.add(rel);
    if (!rel.endsWith(".ts") && !rel.endsWith(".tsx")) continue;
    const text = readFileSync(abs, "utf8");
    for (const spec of importSpecifiers(text)) {
      const next = resolveEngineSpecifier(root, rel, spec);
      if (next && !seen.has(next)) queue.push(next);
    }
  }
  return [...seen].sort();
}
