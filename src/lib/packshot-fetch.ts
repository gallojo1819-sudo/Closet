/**
 * Download a candidate packshot. Shared by the existing official search and the
 * upload match. https only; private, loopback, link-local and metadata hosts
 * are refused, including after a redirect. Magic bytes must be an image.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { packshotAllowed, packshotFetchMiss } from "./packshot.ts";

export const PACKSHOT_MAX_BYTES = 6_000_000;
export const PACKSHOT_MAX_REDIRECTS = 3;

export type PackshotLookup = (hostname: string) => Promise<string[]>;

const BLOCKED_HOST = /^(localhost|.*\.localhost|.*\.local)$/i;

function ipv4Octets(ip: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return null;
  const oct = m.slice(1).map(Number);
  if (oct.some((n) => n > 255)) return null;
  return oct;
}

/** Node URL turns `::ffff:127.0.0.1` into `::ffff:7f00:1`. Decode those two hex groups. */
function mappedIpv4(ip: string): string | null {
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (dotted) return dotted[1]!;
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (!hex) return null;
  const hi = Number.parseInt(hex[1]!, 16);
  const lo = Number.parseInt(hex[2]!, 16);
  if (!Number.isFinite(hi) || !Number.isFinite(lo)) return null;
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

function ipv4Private(ip: string): boolean | null {
  const v4 = ipv4Octets(ip);
  if (!v4) return null;
  const [a, b] = v4;
  if (a === 127) return true;
  if (a === 10) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b! >= 16 && b! <= 31) return true;
  if (a === 100 && b! >= 64 && b! <= 127) return true;
  return false;
}

/** Loopback, private, link-local, metadata, unique-local. */
export function isPrivateAddress(ip: string): boolean {
  const host = ip.replace(/^\[|\]$/g, "").toLowerCase();
  const mapped = mappedIpv4(host);
  const v4 = ipv4Private(mapped ?? host);
  if (v4 != null) return v4;
  if (host === "::1" || host === "::") return true;
  if (host.startsWith("fc") || host.startsWith("fd")) return true;
  if (host.startsWith("fe8") || host.startsWith("fe9") || host.startsWith("fea") || host.startsWith("feb")) return true;
  return false;
}

export function hostnameBlocked(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) return true;
  if (BLOCKED_HOST.test(host)) return true;
  if (isIP(host)) return true;
  return false;
}

export function imageMagic(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.length >= 6 && buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return "image/gif";
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "image/webp";
  }
  if (buf.length >= 12 && buf[4] === 0x66 && buf[5] === 0x74 && buf[6] === 0x79 && buf[7] === 0x70) {
    const brand = buf.subarray(8, 12).toString("ascii");
    if (brand.startsWith("avif") || brand.startsWith("avis") || brand === "mif1") return "image/avif";
  }
  return null;
}

async function defaultLookup(hostname: string): Promise<string[]> {
  const rows = await lookup(hostname, { all: true });
  return rows.map((r) => r.address);
}

export async function hostResolvesPublic(
  hostname: string,
  resolve: PackshotLookup = defaultLookup,
): Promise<boolean> {
  if (hostnameBlocked(hostname)) return false;
  try {
    const addrs = await resolve(hostname);
    if (!addrs.length) return false;
    return addrs.every((ip) => !isPrivateAddress(ip));
  } catch {
    return false;
  }
}

export async function urlSafeToFetch(
  raw: string,
  resolve: PackshotLookup = defaultLookup,
): Promise<URL | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (!packshotAllowed(url.href)) return null;
  if (!(await hostResolvesPublic(url.hostname, resolve))) return null;
  return url;
}

export type FetchLike = (
  url: string,
  init: { headers: Record<string, string>; redirect: "manual"; signal: AbortSignal },
) => Promise<Response>;

async function cancelBody(res: Response): Promise<void> {
  try {
    await res.body?.cancel();
  } catch {
    /* already closed */
  }
}

/**
 * Read at most `max` bytes. Content-Length over the cap is refused before any
 * body read. A stream that grows past the cap cancels the reader at once.
 */
export async function readCappedBody(res: Response, max: number): Promise<Buffer | null> {
  const rawLen = res.headers.get("content-length");
  if (rawLen) {
    const n = Number(rawLen);
    if (Number.isFinite(n) && n > max) {
      await cancelBody(res);
      return null;
    }
  }
  const body = res.body;
  if (!body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > max) return null;
    return buf;
  }
  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel();
        return null;
      }
      chunks.push(Buffer.from(value));
    }
  } catch {
    try {
      await reader.cancel();
    } catch {
      /* */
    }
    return null;
  }
  return Buffer.concat(chunks, total);
}

/**
 * GET an image. Follows at most 3 redirects, re-checking each hop.
 * Returns a data URL, or null on any miss.
 */
export async function fetchPackshot(
  url: string,
  opts: {
    timeoutMs?: number;
    fetchFn?: FetchLike;
    resolve?: PackshotLookup;
  } = {},
): Promise<string | null> {
  const timeoutMs = opts.timeoutMs ?? 15000;
  const fetchFn = opts.fetchFn ?? (fetch as unknown as FetchLike);
  const resolve = opts.resolve ?? defaultLookup;
  const deadline = Date.now() + timeoutMs;
  let current = url;
  try {
    for (let hop = 0; hop <= PACKSHOT_MAX_REDIRECTS; hop++) {
      const left = deadline - Date.now();
      if (left <= 0) return null;
      const safe = await urlSafeToFetch(current, resolve);
      if (!safe) return null;
      const res = await fetchFn(safe.href, {
        headers: {
          Accept: "image/avif,image/webp,image/apng,image/jpeg,image/png,image/*",
          "User-Agent": "Closet/1.0",
        },
        redirect: "manual",
        signal: AbortSignal.timeout(left),
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc || hop === PACKSHOT_MAX_REDIRECTS) return null;
        current = new URL(loc, safe).href;
        continue;
      }
      const buf = await readCappedBody(res, PACKSHOT_MAX_BYTES);
      if (!buf) return null;
      if (packshotFetchMiss(res.status, buf.byteLength)) return null;
      const mime = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (mime && !mime.startsWith("image/")) return null;
      const magic = imageMagic(buf);
      if (!magic) return null;
      const type = mime.startsWith("image/") ? mime : magic;
      return `data:${type};base64,${buf.toString("base64")}`;
    }
    return null;
  } catch {
    return null;
  }
}
