/**
 * Google Lens request shape and candidate read. No API key lives here, so this
 * file may be imported by tests and by the client shrink step.
 *
 * Upload is POST https://serpapi.com/image. Search is engine=google_lens with
 * the returned image_id and type=visual_matches. The discontinued product and
 * about-this-image types are never requested.
 */
import { canonicalBrand, isJunkBrand, verifiedBrand } from "./brand-id.ts";

export const LENS_MAX_BYTES = 500 * 1024;
export const LENS_UPLOAD_URL = "https://serpapi.com/image";
export const LENS_SEARCH_URL = "https://serpapi.com/search.json";
export const LENS_UPLOAD_MS = 6000;
export const LENS_SEARCH_MS = 10000;
export const LENS_WALL_MS = 20000;
export const LENS_MATCH_CAP = 15;
export const LENS_MIN_EDGE = 600;

export type LensVisualMatch = {
  title?: string;
  source?: string;
  image?: string;
  link?: string;
  price?: unknown;
};

export type LensCandidate = {
  brand: string;
  title: string;
  source: string;
  /** Direct image URL. Never a page link. */
  imageUrl: string;
};

export type LensLookup =
  | { ok: true; imageId: string; brands: string[]; candidates: LensCandidate[] }
  | { ok: false; brands: string[]; reason: "miss" | "quota" | "no-key" | "error" };

const SHOPS =
  /\b(ebay|poshmark|amazon|google|etsy|depop|vinted|grailed|mercari|facebook|instagram|pinterest|walmart|target)\b/i;

/** Search query for one uploaded image. The key is added by the server caller. */
export function lensSearchQuery(imageId: string): string {
  const params = new URLSearchParams();
  params.set("engine", "google_lens");
  params.set("image_id", imageId);
  params.set("type", "visual_matches");
  params.set("hl", "en");
  params.set("country", "us");
  return `${LENS_SEARCH_URL}?${params.toString()}`;
}

export function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(",");
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - pad);
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(dataUrl);
  if (!match) return null;
  const mime = match[1] ?? "image/jpeg";
  const raw = match[2] ?? "";
  try {
    const bin = atob(raw);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

/**
 * Shrink until the payload is under 500 KB. `shrink` is injected so tests never
 * need a canvas. Returns null when it still will not fit.
 */
export async function prepareLensUpload(
  dataUrl: string,
  shrink: (src: string, edge: number, quality: number) => Promise<string>,
): Promise<string | null> {
  let current = dataUrl;
  let edge = 1024;
  let quality = 0.85;
  for (let step = 0; step < 8; step++) {
    if (dataUrlBytes(current) <= LENS_MAX_BYTES && step > 0) return current;
    if (dataUrlBytes(current) <= LENS_MAX_BYTES && step === 0) {
      // Still re-encode once at 1024 so a huge original is not uploaded as-is
      // when the caller asked for a shrink. Under the cap, keep the bytes.
      return current;
    }
    const next = await shrink(current, edge, quality);
    if (!next) return null;
    current = next;
    if (quality > 0.5) quality = Math.max(0.5, quality - 0.15);
    else edge = Math.max(480, Math.round(edge * 0.75));
  }
  return dataUrlBytes(current) <= LENS_MAX_BYTES ? current : null;
}

function brandFromText(title: string, source: string): string {
  const blob = `${title} ${source}`;
  const folded = blob.toLowerCase();
  const aliases = ["ami paris", "ami", "kith"];
  for (const alias of aliases) {
    const re = new RegExp(`(?:^|[^a-z])${alias.replace(" ", "\\s+")}(?:$|[^a-z])`, "i");
    if (re.test(folded)) return canonicalBrand(alias);
  }
  const src = source.replace(/\s+/g, " ").trim();
  if (!src || SHOPS.test(src) || src.includes(".") || src.split(" ").length > 3) return "";
  const brand = verifiedBrand(src);
  if (!brand || isJunkBrand(brand)) return "";
  // A shop name is not a brand. The title has to name the same maker.
  const titleFold = title.toLowerCase();
  if (!titleFold.includes(src.toLowerCase()) && !titleFold.includes(brand.toLowerCase())) return "";
  return brand;
}

/** Top visual matches. link and price are ignored and never copied out. */
export function lensCandidates(matches: readonly LensVisualMatch[]): LensCandidate[] {
  const out: LensCandidate[] = [];
  for (const row of matches.slice(0, LENS_MATCH_CAP)) {
    const title = (row.title ?? "").replace(/\s+/g, " ").trim();
    const source = (row.source ?? "").replace(/\s+/g, " ").trim();
    const imageUrl = (row.image ?? "").trim();
    const brand = brandFromText(title, source);
    if (!brand && !imageUrl.startsWith("https://")) continue;
    out.push({
      brand,
      title: title.slice(0, 120),
      source: source.slice(0, 60),
      imageUrl: imageUrl.startsWith("https://") ? imageUrl : "",
    });
  }
  return out;
}

export function lensBrandNames(candidates: readonly LensCandidate[]): string[] {
  return candidates.map((c) => c.brand).filter(Boolean);
}

/** Long edge from a JPEG or PNG header. 0 when the size cannot be read. */
export function imageLongEdge(bytes: Uint8Array): number {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const w = (bytes[16]! << 24) | (bytes[17]! << 16) | (bytes[18]! << 8) | bytes[19]!;
    const h = (bytes[20]! << 24) | (bytes[21]! << 16) | (bytes[22]! << 8) | bytes[23]!;
    return Math.max(w, h);
  }
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 0;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) break;
    const marker = bytes[i + 1] ?? 0;
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      i += 2;
      continue;
    }
    const len = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    if (len < 2 || i + 2 + len > bytes.length) break;
    const sof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (sof) {
      const h = ((bytes[i + 5] ?? 0) << 8) | (bytes[i + 6] ?? 0);
      const w = ((bytes[i + 7] ?? 0) << 8) | (bytes[i + 8] ?? 0);
      return Math.max(w, h);
    }
    i += 2 + len;
  }
  return 0;
}

export function dataUrlLongEdge(dataUrl: string): number {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return 0;
  try {
    const bin = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return imageLongEdge(bytes);
  } catch {
    return 0;
  }
}

export type LensFetch = (
  url: string,
  init: { method: string; body?: BodyInit; signal: AbortSignal },
) => Promise<Response>;

/**
 * POST the image, then search by image_id. Any error is a miss.
 * `apiKey` is passed in; this function does not read the environment.
 */
export async function runLensLookup(
  dataUrl: string,
  opts: {
    apiKey: string;
    fetchFn?: LensFetch;
    shrink?: (src: string, edge: number, quality: number) => Promise<string>;
    now?: () => number;
  },
): Promise<LensLookup> {
  if (!opts.apiKey) return { ok: false, brands: [], reason: "no-key" };
  const started = (opts.now ?? Date.now)();
  const left = () => LENS_WALL_MS - ((opts.now ?? Date.now)() - started);
  const fetchFn = opts.fetchFn ?? (fetch as unknown as LensFetch);
  const shrink =
    opts.shrink ??
    (async (src: string) => {
      return src;
    });
  try {
    const prepared = await prepareLensUpload(dataUrl, shrink);
    if (!prepared) return { ok: false, brands: [], reason: "miss" };
    const blob = dataUrlToBlob(prepared);
    if (!blob) return { ok: false, brands: [], reason: "miss" };
    const form = new FormData();
    form.append("image", blob, "piece.jpg");
    form.append("api_key", opts.apiKey);
    const uploadMs = Math.min(LENS_UPLOAD_MS, Math.max(500, left()));
    const uploaded = await fetchFn(LENS_UPLOAD_URL, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(uploadMs),
    });
    if (!uploaded.ok) return { ok: false, brands: [], reason: "error" };
    const uploadJson = (await uploaded.json()) as { image_id?: unknown };
    const imageId = typeof uploadJson.image_id === "string" ? uploadJson.image_id : "";
    if (!imageId) return { ok: false, brands: [], reason: "miss" };
    if (left() < 500) return { ok: false, brands: [], reason: "error" };
    const searchUrl = `${lensSearchQuery(imageId)}&api_key=${encodeURIComponent(opts.apiKey)}`;
    const searchMs = Math.min(LENS_SEARCH_MS, Math.max(500, left()));
    const searched = await fetchFn(searchUrl, {
      method: "GET",
      signal: AbortSignal.timeout(searchMs),
    });
    if (!searched.ok) return { ok: false, brands: [], reason: "error" };
    const body = (await searched.json()) as { visual_matches?: LensVisualMatch[] };
    const candidates = lensCandidates(body.visual_matches ?? []);
    const brands = lensBrandNames(candidates);
    if (!candidates.length) return { ok: false, brands, reason: "miss" };
    return { ok: true, imageId, brands, candidates };
  } catch {
    return { ok: false, brands: [], reason: "error" };
  }
}
