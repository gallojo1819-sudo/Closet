/**
 * Saved engine rows are keyed by this hash of the engine sources, not by the
 * deploy commit. A deploy that does not touch these files keeps the cache.
 * Any change to one of them misses.
 *
 * The list is the engine the Lookbook and Today chips run: the pick, the
 * rotation, the family rules, and the detectors. Routes, components and tests
 * are not part of it.
 */

export const ENGINE_SOURCE_PATHS = [
  "src/lib/rotation.ts",
  "src/lib/style.ts",
  "src/lib/style-family.ts",
  "src/lib/detectors/behavior.ts",
  "src/lib/detectors/cells.ts",
  "src/lib/detectors/detect.ts",
  "src/lib/detectors/ideas.ts",
  "src/lib/detectors/layer-pass.ts",
  "src/lib/detectors/palette.ts",
  "src/lib/detectors/usual.ts",
] as const;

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
