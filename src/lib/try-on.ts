/**
 * Dedicated try-on: one garment per pass, bottom then top then outer.
 * Shoes are not sent. The HTTP call lives here so tests can mock fetch;
 * the key is read only by the server function in ai.ts.
 * No image bytes, prompts, or keys are logged from this module.
 */

export const TRYON_MIN_EDGE = 1024;
export const TRYON_PERSON_MAX_EDGE = 1536;

export const FASHN_RUN_URL = "https://api.fashn.ai/v1/run";
export const FASHN_STATUS_BASE = "https://api.fashn.ai/v1/status/";
export const FASHN_MODEL = "tryon-v1.6";

/** One run POST may sit in queue before it returns an id. */
export const TRYON_RUN_TIMEOUT_MS = 12_000;
/** One status GET. */
export const TRYON_STATUS_TIMEOUT_MS = 8_000;
/** Give up polling one pass. Balanced runs are usually a few seconds. */
export const TRYON_POLL_BUDGET_MS = 22_000;
export const TRYON_POLL_INTERVAL_MS = 2_000;

export const TRYON_LEGS_KIT = "On you cropped to the legs — keeping the kit.";
export const TRYON_EXTRAS_KIT = "On you invented a garment that isn’t in the closet — keeping the kit.";

export type TryOnSlot = "bottom" | "top" | "outer" | "shoe";
export type FashnCategory = "tops" | "bottoms" | "one-pieces";
export type TryOnKind = "person" | "garment";

export type ScaledTryOnImage = {
  dataUrl: string;
  width: number;
  height: number;
};

export type TryOnPassResult =
  | { ok: true; image: string }
  | { ok: false; fallback: boolean; error: string };

export type DedicatedPiece = {
  id: string;
  slot: TryOnSlot;
  coverHash: string;
  category?: string;
  image: ScaledTryOnImage;
};

const PASS_RANK: Record<Exclude<TryOnSlot, "shoe">, number> = {
  bottom: 0,
  top: 1,
  outer: 2,
};

export function longEdge(size: { width: number; height: number }): number {
  return Math.max(size.width, size.height);
}

/** Person long edge is 1024–1536. Each garment is sent at 1024. */
export function edgeForTryOn(kind: TryOnKind, sourceLong: number): number {
  const long = Math.max(1, Math.round(sourceLong) || 1);
  switch (kind) {
    case "garment":
      return TRYON_MIN_EDGE;
    case "person":
      if (long < TRYON_MIN_EDGE) return TRYON_MIN_EDGE;
      if (long > TRYON_PERSON_MAX_EDGE) return TRYON_PERSON_MAX_EDGE;
      return long;
    default: {
      const neverKind: never = kind;
      return neverKind;
    }
  }
}

function slotRank(slot: TryOnSlot): number {
  switch (slot) {
    case "bottom":
      return PASS_RANK.bottom;
    case "top":
      return PASS_RANK.top;
    case "outer":
      return PASS_RANK.outer;
    case "shoe":
      return 9;
    default: {
      const neverSlot: never = slot;
      return neverSlot;
    }
  }
}

/** Bottom, then top, then outer. Shoes are left out. */
export function tryOnPassOrder<T extends { slot: TryOnSlot }>(pieces: readonly T[]): T[] {
  const kept: T[] = [];
  for (const piece of pieces) {
    if (piece.slot === "shoe") continue;
    kept.push(piece);
  }
  return kept.sort((a, b) => slotRank(a.slot) - slotRank(b.slot));
}

export function tryOnCategory(slot: Exclude<TryOnSlot, "shoe">, category?: string): FashnCategory {
  switch (slot) {
    case "bottom":
      return "bottoms";
    case "top":
      return category === "dress" ? "one-pieces" : "tops";
    case "outer":
      return "tops";
    default: {
      const neverSlot: never = slot;
      return neverSlot;
    }
  }
}

/** Stable short token for a cover src when the byte hash is not ready yet. */
export function shortToken(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16);
}

/** Ref photo hash, then each garment id with its cover hash. Order of ids does not matter. */
export function tryOnCacheToken(
  refHash: string,
  pieces: readonly { id: string; coverHash: string }[],
): string {
  const rows = [...pieces].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const ref = refHash.trim() || "noref";
  return `${ref}~${rows.map((row) => `${row.id}@${row.coverHash || "nocover"}`).join(",")}`;
}

export function tryOnStorageKey(token: string): string {
  return `idb:tryon:v1:${token}`;
}

export function refuseUnguardedTryOn(flags: { legsOnly: boolean; extras: boolean }): string | null {
  if (flags.legsOnly) return TRYON_LEGS_KIT;
  if (flags.extras) return TRYON_EXTRAS_KIT;
  return null;
}

/**
 * The kit stays when a guard fails, and nothing is stored.
 * `put` runs only after both guards pass.
 */
export async function storeTryOnIfGuarded(
  image: string,
  flags: { legsOnly: boolean; extras: boolean },
  put: (image: string) => Promise<void>,
): Promise<string> {
  const reason = refuseUnguardedTryOn(flags);
  if (reason) throw new Error(reason);
  await put(image);
  return image;
}

export type TryOnScaler = (
  src: string,
  longEdge: number,
  kind: TryOnKind,
) => Promise<ScaledTryOnImage>;

export async function buildTryOnInputs<T extends { id: string; slot: TryOnSlot; coverHash: string; category?: string }>(
  args: {
    personSrc: string;
    personSourceLong: number;
    garments: (T & { src: string; sourceLong: number })[];
    scale: TryOnScaler;
  },
): Promise<{ person: ScaledTryOnImage; pieces: (T & { image: ScaledTryOnImage })[] }> {
  const personEdge = edgeForTryOn("person", args.personSourceLong);
  const person = await args.scale(args.personSrc, personEdge, "person");
  const pieces: (T & { image: ScaledTryOnImage })[] = [];
  for (const garment of args.garments) {
    if (garment.slot === "shoe") {
      pieces.push({ ...garment, image: { dataUrl: "", width: 0, height: 0 } });
      continue;
    }
    const edge = edgeForTryOn("garment", garment.sourceLong);
    const image = await args.scale(garment.src, edge, "garment");
    pieces.push({ ...garment, image });
  }
  return { person, pieces };
}

export type FashnRunBody = {
  model_name: typeof FASHN_MODEL;
  inputs: {
    model_image: string;
    garment_image: string;
    category: FashnCategory;
    garment_photo_type: "flat-lay";
    mode: "balanced";
    num_samples: 1;
    output_format: "png";
    return_base64: true;
  };
};

export function buildFashnRunBody(input: {
  modelImage: string;
  garmentImage: string;
  category: FashnCategory;
}): FashnRunBody {
  return {
    model_name: FASHN_MODEL,
    inputs: {
      model_image: input.modelImage,
      garment_image: input.garmentImage,
      category: input.category,
      garment_photo_type: "flat-lay",
      mode: "balanced",
      num_samples: 1,
      output_format: "png",
      return_base64: true,
    },
  };
}

type PassCall = {
  id: string;
  image: ScaledTryOnImage;
  category: FashnCategory;
};

function edgesReady(person: ScaledTryOnImage, passes: readonly PassCall[]): boolean {
  if (longEdge(person) < TRYON_MIN_EDGE) return false;
  for (const pass of passes) {
    if (longEdge(pass.image) < TRYON_MIN_EDGE) return false;
  }
  return true;
}

/** Chain passes. The next model image is the previous result. Stops at the first failure. */
export async function applyTryOnPasses(args: {
  person: ScaledTryOnImage;
  passes: readonly PassCall[];
  pass: (input: { modelImage: string; garmentImage: string; category: FashnCategory }) => Promise<TryOnPassResult>;
}): Promise<
  | { ok: true; image: string; calls: number }
  | { ok: false; fallback: boolean; error: string; calls: number }
> {
  if (!args.passes.length || !edgesReady(args.person, args.passes)) {
    return { ok: false, fallback: true, error: "Try-on is unavailable.", calls: 0 };
  }
  let modelImage = args.person.dataUrl;
  let calls = 0;
  for (const pass of args.passes) {
    calls += 1;
    let result: TryOnPassResult;
    try {
      result = await args.pass({
        modelImage,
        garmentImage: pass.image.dataUrl,
        category: pass.category,
      });
    } catch {
      return { ok: false, fallback: true, error: "Try-on failed.", calls };
    }
    if (!result.ok) return { ...result, calls };
    modelImage = result.image;
  }
  return { ok: true, image: modelImage, calls };
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const PREDICTION_ID = /^[A-Za-z0-9_-]+$/;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function imageFromOutput(
  output: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<string | null> {
  if (output.startsWith("data:image/")) return output;
  if (!output.startsWith("https://")) return null;
  try {
    const res = await fetchImpl(output, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const mime = (res.headers.get("content-type") ?? "image/png").split(";")[0] ?? "image/png";
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.byteLength) return null;
    return `data:${mime};base64,${bytesToBase64(bytes)}`;
  } catch {
    return null;
  }
}

export async function runFashnPass(args: {
  apiKey: string;
  modelImage: string;
  garmentImage: string;
  category: FashnCategory;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  runTimeoutMs?: number;
  statusTimeoutMs?: number;
  pollBudgetMs?: number;
  pollIntervalMs?: number;
}): Promise<{ ok: true; image: string; polled: number } | { ok: false; error: string; polled: number }> {
  const fetchImpl = args.fetchImpl ?? fetch;
  const sleep = args.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = args.now ?? Date.now;
  const runTimeoutMs = args.runTimeoutMs ?? TRYON_RUN_TIMEOUT_MS;
  const statusTimeoutMs = args.statusTimeoutMs ?? TRYON_STATUS_TIMEOUT_MS;
  const pollBudgetMs = args.pollBudgetMs ?? TRYON_POLL_BUDGET_MS;
  const pollIntervalMs = args.pollIntervalMs ?? TRYON_POLL_INTERVAL_MS;
  if (!args.apiKey) return { ok: false, error: "no-key", polled: 0 };

  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${args.apiKey}`,
  };
  let runJson: unknown;
  try {
    const res = await fetchImpl(FASHN_RUN_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(
        buildFashnRunBody({
          modelImage: args.modelImage,
          garmentImage: args.garmentImage,
          category: args.category,
        }),
      ),
      signal: AbortSignal.timeout(runTimeoutMs),
    });
    runJson = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: "run", polled: 0 };
  } catch {
    return { ok: false, error: "run", polled: 0 };
  }

  const started = runJson as { id?: unknown; error?: unknown } | null;
  const id = typeof started?.id === "string" ? started.id : "";
  if (!id || !PREDICTION_ID.test(id) || started?.error) return { ok: false, error: "run", polled: 0 };

  const statusUrl = `${FASHN_STATUS_BASE}${id}`;
  const deadline = now() + pollBudgetMs;
  let polled = 0;
  while (now() < deadline) {
    polled += 1;
    let statusJson: unknown;
    try {
      const res = await fetchImpl(statusUrl, {
        method: "GET",
        headers: { Authorization: headers.Authorization },
        signal: AbortSignal.timeout(statusTimeoutMs),
      });
      statusJson = await res.json().catch(() => null);
      if (!res.ok) return { ok: false, error: "status", polled };
    } catch {
      return { ok: false, error: "status", polled };
    }
    const status = statusJson as { status?: unknown; output?: unknown } | null;
    const state = typeof status?.status === "string" ? status.status : "";
    if (state === "completed") {
      const output = Array.isArray(status?.output) ? status.output[0] : null;
      if (typeof output !== "string" || !output) return { ok: false, error: "empty", polled };
      const image = await imageFromOutput(output, fetchImpl, statusTimeoutMs);
      if (!image) return { ok: false, error: "empty", polled };
      return { ok: true, image, polled };
    }
    if (state === "failed" || (state !== "starting" && state !== "in_queue" && state !== "processing")) {
      return { ok: false, error: "failed", polled };
    }
    if (now() + pollIntervalMs >= deadline) break;
    await sleep(pollIntervalMs);
  }
  return { ok: false, error: "timeout", polled };
}

/** A pass function that never calls the network when the key is missing. */
export function fashnPassFromKey(args: {
  apiKey: string | undefined;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): (input: { modelImage: string; garmentImage: string; category: FashnCategory }) => Promise<TryOnPassResult> {
  return async (input) => {
    if (!args.apiKey) return { ok: false, fallback: true, error: "Try-on is unavailable." };
    const result = await runFashnPass({
      apiKey: args.apiKey,
      modelImage: input.modelImage,
      garmentImage: input.garmentImage,
      category: input.category,
      fetchImpl: args.fetchImpl,
      sleep: args.sleep,
      now: args.now,
    });
    if (!result.ok) return { ok: false, fallback: true, error: "Try-on failed." };
    return { ok: true, image: result.image };
  };
}

export type DedicatedTryOnResult =
  | { ok: true; image: string; runs: number; fromCache: boolean }
  | { ok: false; error: string; runs: number };

/**
 * Cache, then one pass per garment except shoes, then the grok fallback.
 * `runs` counts pass invocations. A missing key does not call fetch.
 */
export async function runDedicatedTryOn(args: {
  apiKey: string | undefined;
  person: ScaledTryOnImage;
  pieces: readonly DedicatedPiece[];
  refHash: string;
  grok: () => Promise<{ ok: true; image: string } | { ok: false; error: string }>;
  fetchImpl?: FetchLike;
  cacheGet?: (token: string) => Promise<string | null>;
  cacheSet?: (token: string, image: string) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Promise<DedicatedTryOnResult> {
  const token = tryOnCacheToken(
    args.refHash,
    args.pieces.map((piece) => ({ id: piece.id, coverHash: piece.coverHash })),
  );
  if (args.cacheGet) {
    const hit = await args.cacheGet(token);
    if (hit) return { ok: true, image: hit, runs: 0, fromCache: true };
  }
  const ordered = tryOnPassOrder(args.pieces);
  const passes: PassCall[] = [];
  for (const piece of ordered) {
    if (piece.slot === "shoe") continue;
    passes.push({
      id: piece.id,
      image: piece.image,
      category: tryOnCategory(piece.slot, piece.category),
    });
  }
  const applied = await applyTryOnPasses({
    person: args.person,
    passes,
    pass: fashnPassFromKey({
      apiKey: args.apiKey,
      fetchImpl: args.fetchImpl,
      sleep: args.sleep,
      now: args.now,
    }),
  });
  if (applied.ok) {
    if (args.cacheSet) await args.cacheSet(token, applied.image);
    return { ok: true, image: applied.image, runs: applied.calls, fromCache: false };
  }
  if (!applied.fallback) return { ok: false, error: applied.error, runs: applied.calls };
  const grok = await args.grok();
  if (!grok.ok) return { ok: false, error: grok.error, runs: applied.calls };
  if (args.cacheSet) await args.cacheSet(token, grok.image);
  return { ok: true, image: grok.image, runs: applied.calls, fromCache: false };
}
