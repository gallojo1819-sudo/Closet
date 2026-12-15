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
export const TRYON_FAILED_AGAIN = "Try-on failed. Tap to try again.";
export const TRYON_SHOES_NOTE = "Shoes aren't shown in this preview.";
export const TRYON_SAVED_NOTE = "Not saved over your photos.";
export const TRYON_PRIVACY_NOTE = "Your photo is sent to our try-on service to make this preview.";
/** CDN host for a completed output URL. Anything else is dropped. */
export const TRYON_OUTPUT_HOST = "cdn.fashn.ai";
export const TRYON_SOURCE = "fashn" as const;
export const PREVIEW_SOURCE = "grok" as const;
export type DressSource = typeof TRYON_SOURCE | typeof PREVIEW_SOURCE;

/** The shoes line is only true of a dedicated try-on. A preview fallback can include them. */
export function tryOnResultNote(source: DressSource | null): string {
  if (source === TRYON_SOURCE) return `${TRYON_SAVED_NOTE} ${TRYON_SHOES_NOTE}`;
  return TRYON_SAVED_NOTE;
}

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

/**
 * Outer still goes out as tops. A grok outer pass is only to be built if a paid
 * test shows the FASHN outer pass replacing the shirt.
 */
export const OUTER_PASS_PROVIDER: "fashn" | "grok" = "fashn";

export function tryOnCategory(slot: Exclude<TryOnSlot, "shoe">, category?: string): FashnCategory {
  switch (slot) {
    case "bottom":
      return "bottoms";
    case "top":
      return category === "dress" ? "one-pieces" : "tops";
    case "outer":
      /* The documented categories are auto, tops, bottoms, and one-pieces. tops is the upper-body slot. */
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

/** Full render from the dedicated try-on only. A preview fallback is not stored here. */
export function tryOnStorageKey(token: string): string {
  return `idb:tryon:v1:fashn:${token}`;
}

/** Last finished pass when the chain stops early, so Try again does not repeat it. */
export function tryOnPartialKey(token: string): string {
  return `${tryOnStorageKey(token)}:partial`;
}

export function tryOnPartialCountKey(token: string): string {
  return `${tryOnPartialKey(token)}:done`;
}

/** A stopped chain. `partialImage` is the last finished pass, when one finished. */
export class TryOnPartial extends Error {
  readonly partialImage: string | null;
  readonly done: number;
  constructor(message: string, partial: { image: string; done: number } | null) {
    super(message);
    this.name = "TryOnPartial";
    this.partialImage = partial?.image ?? null;
    this.done = partial?.done ?? 0;
  }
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
    output_format: "jpeg";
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
      output_format: "jpeg",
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

export type TryOnChain = {
  ok: boolean;
  fallback: boolean;
  aborted: boolean;
  succeeded: number;
  calls: number;
  error: string;
  image?: string;
};

/**
 * After the chain: keep a finished render, use the preview fallback only when
 * nothing was billed, or stop (kit stays) once a pass has succeeded or the
 * client budget has cancelled the rest.
 */
export function tryOnFollowup(chain: TryOnChain): "keep" | "grok" | "stop" {
  if (chain.ok) return "keep";
  if (chain.aborted || chain.succeeded > 0) return "stop";
  if (chain.fallback) return "grok";
  return "stop";
}

/** Chain passes. The next model image is the previous result. Stops at the first failure. */
export async function applyTryOnPasses(args: {
  person: ScaledTryOnImage;
  passes: readonly PassCall[];
  pass: (input: { modelImage: string; garmentImage: string; category: FashnCategory }) => Promise<TryOnPassResult>;
  signal?: AbortSignal;
  /** Passes already finished on a resumed chain. They count as billed. */
  alreadySucceeded?: number;
  /** A resumed image is a previous output, not a freshly scaled photo. */
  trustPerson?: boolean;
  /**
   * The grok pass accepts a still the dedicated pass would refuse for size.
   * Dedicated calls keep the 1024 floor.
   */
  allowShortEdges?: boolean;
}): Promise<TryOnChain> {
  const already = args.alreadySucceeded ?? 0;
  if (!args.passes.length) {
    if (already > 0) {
      return { ok: true, fallback: false, aborted: false, succeeded: already, calls: 0, error: "", image: args.person.dataUrl };
    }
    return { ok: false, fallback: true, aborted: false, succeeded: 0, calls: 0, error: "Try-on is unavailable." };
  }
  if (!args.allowShortEdges && !args.trustPerson && !edgesReady(args.person, args.passes)) {
    return { ok: false, fallback: already === 0, aborted: false, succeeded: already, calls: 0, error: "Try-on is unavailable.", image: already ? args.person.dataUrl : undefined };
  }
  if (!args.allowShortEdges && args.trustPerson && args.passes.some((pass) => longEdge(pass.image) < TRYON_MIN_EDGE)) {
    return { ok: false, fallback: false, aborted: false, succeeded: already, calls: 0, error: "Try-on is unavailable.", image: args.person.dataUrl };
  }
  let modelImage = args.person.dataUrl;
  let calls = 0;
  let succeeded = already;
  for (const pass of args.passes) {
    if (args.signal?.aborted) {
      return {
        ok: false,
        fallback: false,
        aborted: true,
        succeeded,
        calls,
        error: "timeout",
        image: succeeded > 0 ? modelImage : undefined,
      };
    }
    calls += 1;
    let result: TryOnPassResult;
    try {
      result = await args.pass({
        modelImage,
        garmentImage: pass.image.dataUrl,
        category: pass.category,
      });
    } catch {
      return {
        ok: false,
        fallback: succeeded === 0,
        aborted: false,
        succeeded,
        calls,
        error: "Try-on failed.",
        image: succeeded > 0 ? modelImage : undefined,
      };
    }
    if (args.signal?.aborted) {
      if (result.ok) {
        succeeded += 1;
        modelImage = result.image;
      }
      return {
        ok: false,
        fallback: false,
        aborted: true,
        succeeded,
        calls,
        error: "timeout",
        image: succeeded > 0 ? modelImage : undefined,
      };
    }
    if (!result.ok) {
      return {
        ok: false,
        fallback: result.fallback && succeeded === 0,
        aborted: false,
        succeeded,
        calls,
        error: result.error,
        image: succeeded > 0 ? modelImage : undefined,
      };
    }
    modelImage = result.image;
    succeeded += 1;
  }
  return { ok: true, fallback: false, aborted: false, succeeded, calls, error: "", image: modelImage };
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

/** A data URI, or an https URL on the output CDN. Other hosts are refused. */
export function tryOnOutputUrl(output: string): string | null {
  if (output.startsWith("data:image/")) return output;
  let url: URL;
  try {
    url = new URL(output);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== TRYON_OUTPUT_HOST) return null;
  return output;
}

async function imageFromOutput(
  output: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<string | null> {
  const allowed = tryOnOutputUrl(output);
  if (!allowed) return null;
  if (allowed.startsWith("data:image/")) return allowed;
  try {
    const res = await fetchImpl(allowed, { signal: AbortSignal.timeout(timeoutMs) });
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
  const token = tryOnStorageKey(
    tryOnCacheToken(
      args.refHash,
      args.pieces.map((piece) => ({ id: piece.id, coverHash: piece.coverHash })),
    ),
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
  const follow = tryOnFollowup(applied);
  if (follow === "keep" && applied.image) {
    if (args.cacheSet) await args.cacheSet(token, applied.image);
    return { ok: true, image: applied.image, runs: applied.calls, fromCache: false };
  }
  if (follow === "stop") return { ok: false, error: applied.aborted ? "timeout" : TRYON_FAILED_AGAIN, runs: applied.calls };
  const grok = await args.grok();
  if (!grok.ok) return { ok: false, error: grok.error, runs: applied.calls };
  return { ok: true, image: grok.image, runs: applied.calls, fromCache: false };
}
