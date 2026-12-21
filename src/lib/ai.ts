import { createServerFn } from "@tanstack/react-start";
import { callerGate, closetCaller } from "./auth/closet-caller";
import { CAMERA_TAG_RULES, cameraPieceCategory } from "./camera-tag";
import { womenswearOn } from "./one-piece";
import { CRITIC_MAX, CRITIC_SYSTEM, parseCriticVerdict, type CriticRow } from "./critic";
import {
  COMPOSE_MAX_TOKENS,
  COMPOSE_MODEL,
  COMPOSE_SYSTEM,
  COMPOSE_TEMPERATURE,
  parseCompose,
} from "./compose";
import { CLEANUP_FIDELITY, cleanupEditFields } from "./clean-up";
import { limitMessageForTier, runCleanupPrint } from "./auth/ai-quota";
import { callerAccessTier } from "./auth/beta-access";
import { heldCleanupPrompt } from "./held-prompt";
import { groupImageInput, parseGroupScan, type GroupScanResult } from "./group-scan";
import { parseScanClass, type ScanClass, type ScanSlot } from "./scan";
import type { StylistPageContext } from "./stylist-page";
import { askStylistCore, phasesLine, type ChatFn, type StylistAskResult } from "./stylist-ask";
import type { TasteMemory } from "./taste";
import { parseFit } from "./fit-tag";
import { parseCues, parseCutRead, type CutRead } from "./cut-read";
import type { Category, CutFit, CutLength, Garment, GarmentFit, KnitWeight, LegCut } from "./types";
import { ONME_TIMEOUT_MS, SERVER_DEADLINE_MS, onMeDownloadMs } from "./ai-budget";
import { IMAGINE_EDIT_URL, imagineEditBody } from "./tryon/model";
import { runFashnPass, type FashnCategory, type TryOnPassResult } from "./try-on";

export type TagResult = {
  ok: true;
  name: string;
  category: Category;
  subtype: string;
  colors: string[];
  material: string;
  brand: string;
  fit: GarmentFit;
  formality: 1 | 2 | 3 | 4 | 5;
  warmth: 1 | 2 | 3 | 4 | 5;
  tuck?: "in" | "out" | "either";
  /** More than 1 means several garments — do not save the frame as one top. */
  count?: number;
  /** A person wearing clothes is not one garment. */
  person?: boolean;
  cutLength?: CutLength;
  cutFit?: CutFit;
  legCut?: LegCut;
  knitWeight?: KnitWeight;
  /** Search-only visual phrases. Never displayed. */
  cues?: string[];
} | { ok: false; error: string };

type XaiResult = {
  ok: boolean;
  status: number;
  error: string;
  json: unknown;
};

function xaiErrorMessage(json: unknown, text: string, status: number): string {
  if (json && typeof json === "object") {
    const o = json as { error?: unknown; message?: unknown };
    if (typeof o.error === "string" && o.error.trim()) return o.error.trim();
    if (o.error && typeof o.error === "object") {
      const m = (o.error as { message?: unknown }).message;
      if (typeof m === "string" && m.trim()) return m.trim();
    }
    if (typeof o.message === "string" && o.message.trim()) return o.message.trim();
  }
  const t = text.replace(/\s+/g, " ").trim();
  if (t && t.length < 400 && !t.startsWith("<")) return t;
  return `xAI request failed (${status})`;
}

/** How long one model call may take before it is given up as a failed call (the caller falls back). The stylist ask has its own, shorter budget (ai-budget.ts). */
export const XAI_TIMEOUT_MS = 20000;
export { NOTES_TIMEOUT_MS, SERVER_DEADLINE_MS } from "./ai-budget";

async function xaiFetch(url: string, body: unknown, timeoutMs = XAI_TIMEOUT_MS, signal?: AbortSignal): Promise<XaiResult> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) {
    return { ok: false, status: 0, error: "Set XAI_API_KEY.", json: null };
  }
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      /* A call that never returns is a failed call, not a hung request: the caller's fallback answers. */
      signal: signal ?? AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    return { ok: false, status: 0, error: name === "TimeoutError" || name === "AbortError" ? "xAI request timed out" : "xAI request failed", json: null };
  }
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return {
    ok: res.ok,
    status: res.status,
    error: xaiErrorMessage(json, text, res.status),
    json,
  };
}

function imageUrlPart(url: string) {
  return { url, type: "image_url" as const };
}

const CATEGORY_SET = new Set([
  "top",
  "bottom",
  "outerwear",
  "dress",
  "footwear",
  "accessory",
  "other",
]);

/** Server-side naming trace. No image bytes, no key, no closet row. */
function logTag(event: "start" | "ok" | "fail", extra?: { reason?: string; status?: number }) {
  console.error("[closet-name] tagGarment", { event, ...extra });
}

/** Appended to the tag prompt only for a womens or both wardrobe. Mens stays the prompt as written. */
export const WOMENSWEAR_TAG_SENTENCE =
  "Also recognise dresses, jumpsuits, rompers (category dress), skirts (bottom), blouses, camisoles, bodysuits (top), heels, ballet flats, ankle or knee-high boots, sandals (footwear), and handbags (accessory). Dress and skirt length: mini, midi or maxi.";

export function wardrobeTagSuffix(wardrobe: unknown): string {
  return womenswearOn(typeof wardrobe === "string" ? wardrobe : undefined) ? ` ${WOMENSWEAR_TAG_SENTENCE}` : "";
}

export const tagGarment = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { image: string; context?: string; wardrobe?: string }) => input)
  .handler(async ({ data, context }): Promise<TagResult> => {
    logTag("start");
    const gate = await callerGate(context, "tagGarment");
    if (!gate.ok) {
      logTag("fail", { reason: "gate" });
      return { ok: false, error: gate.error };
    }
    const apiKey = process.env.XAI_API_KEY;
    if (!apiKey) {
      logTag("fail", { reason: "no-key" });
      return { ok: false, error: "AI tagging is unavailable here." };
    }

    const userContent: unknown[] = [
      { type: "image_url", image_url: { url: data.image } },
    ];
    if (data.context) {
      userContent.push({ type: "image_url", image_url: { url: data.context } });
    }
    userContent.push({
      type: "text",
      text:
        'Return ONLY JSON: {"name":"Brown suede mules","category":"top|bottom|outerwear|dress|footwear|accessory|other","subtype":"mules","colors":["brown"],"material":"suede","brand":"Giuseppe Zanotti","fit":"slim|regular|relaxed|oversized","formality":3,"warmth":2,"tuck":"in|out|either","count":1,"person":false,"length":"cropped|regular|long","cut":"fitted|regular|boxy|oversized","leg":"slim|tapered|straight|wide","weight":"light|mid|heavy","cues":["flap pockets","horn buttons"]}. Name the FIRST image like a closet label: color + garment (Navy oxford, Grey merino, Brown suede mules, Brown jacket). A pair of shoes is footwear. Two trouser legs joined at a crotch is bottom. Fit from how it lies. oversized = clearly loose, dropped shoulder, or much wider than the body; relaxed = a little loose; regular if unsure. length is the hem: cropped above the hip, long below the hip, regular otherwise; omit on bottoms, shoes and accessories. cut is how the body sits: fitted, regular, boxy, or oversized; omit on bottoms, shoes and accessories. leg is slim, tapered, straight, or wide; bottoms only. weight is light, mid, or heavy; knits and jackets only. cues are short visual phrases (silhouette, pattern, trim, pockets, closure, collar); no brand unless a label is legible. tuck: oxford/shirttail/point collar = in; camp collar/straight hem/resort = out; polo/rugby/overshirt = either; omit if not a shirt. Name the GARMENT fabric color as worn, not the background. Navy is navy, not olive, not black, not charcoal. Maroon/burgundy is not brown. Light blue denim is light blue, not white. Loafers: the leather, not the sole. Brand only when a label is legible, else "". Return colors[] from this list only: navy, light blue, cream, white, ivory, khaki, beige, tan, camel, brown, chocolate, olive, forest, maroon, burgundy, wine, pink, blush, grey, charcoal, black, rust, gold. ' +
        CAMERA_TAG_RULES +
        " " +
        (data.context
          ? " The second image is only the page the garment came from — you may read a brand name from it (Axel Arigato, AMI), nothing else. Never name the garment after the shop or a page ID."
          : " Brand only if a label or logo is legible on the garment itself, else empty.") +
        wardrobeTagSuffix(data.wardrobe),
    });

    const tagged = await xaiFetch("https://api.x.ai/v1/chat/completions", {
      model: "grok-4.5",
      max_tokens: 600,
      temperature: 0.1,
      messages: [
        {
          role: "system",
          content:
            "You tag ONE garment (or one pair of shoes) in the photo. Catalog voice. A pair of mules, loafers, or sneakers photographed from above is footwear — never pants. Read the insole/label brand if it is printed (Giuseppe Zanotti, Golden Goose, AMI). Never a filename. Never a shop name or page ID. Never invent a brand that is not visible. JSON only. " +
              CAMERA_TAG_RULES,
        },
        { role: "user", content: userContent },
      ],
    });
    if (!tagged.ok) {
      logTag("fail", { reason: "http", status: tagged.status });
      return { ok: false, error: tagged.error };
    }
    const body = tagged.json as {
      choices?: { message?: { content?: string } }[];
    };
    const text = body.choices?.[0]?.message?.content ?? "";
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end < start) {
      logTag("fail", { reason: "parse" });
      return { ok: false, error: "Could not read tag." };
    }
    try {
      const parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
      const rawCategory = String(parsed.category ?? "other");
      const name = String(parsed.name ?? "Garment").slice(0, 48);
      const subtype = String(parsed.subtype ?? "").slice(0, 40);
      const category = cameraPieceCategory(
        name,
        subtype,
        CATEGORY_SET.has(rawCategory) ? rawCategory : "other",
      );
      const countRaw = Number(parsed.count);
      const count =
        Number.isFinite(countRaw) && countRaw > 1 ? Math.min(6, Math.round(countRaw)) : 1;
      const person = parsed.person === true;
      const formality = Number(parsed.formality);
      const warmth = Number(parsed.warmth);
      const fit = parseFit(parsed.fit);
      const tuckRaw = String(parsed.tuck ?? "");
      const tuck =
        tuckRaw === "in" || tuckRaw === "out" || tuckRaw === "either"
          ? tuckRaw
          : undefined;
      const cut: CutRead = parseCutRead(parsed, category, subtype);
      const cues = parseCues(parsed.cues);
      logTag("ok");
      return {
        ok: true,
        name,
        category,
        subtype,
        count,
        colors: Array.isArray(parsed.colors)
          ? parsed.colors.filter((c) => typeof c === "string").slice(0, 4)
          : [],
        material: String(parsed.material ?? "").slice(0, 32),
        brand: String(parsed.brand ?? "").slice(0, 40),
        fit,
        formality: (formality >= 1 && formality <= 5 ? formality : 3) as 1 | 2 | 3 | 4 | 5,
        warmth: (warmth >= 1 && warmth <= 5 ? warmth : 3) as 1 | 2 | 3 | 4 | 5,
        tuck,
        person,
        ...cut,
        ...(cues.length ? { cues } : {}),
      };
    } catch {
      logTag("fail", { reason: "parse" });
      return { ok: false, error: "Could not parse tag." };
    }
  });

type EditResult = { ok: true; image: string } | { ok: false; error: string };

export async function imageFromEditJson(json: unknown, timeoutMs = XAI_TIMEOUT_MS): Promise<EditResult> {
  const body = json as { data?: { b64_json?: string; url?: string }[] };
  const first = body.data?.[0];
  if (first?.b64_json) return { ok: true, image: `data:image/png;base64,${first.b64_json}` };
  if (first?.url) {
    const url = first.url;
    const signal = AbortSignal.timeout(timeoutMs);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      /* The signal aborts a real download, body read included. The same deadline
         rejects when headers arrive and the body never ends. */
      return await new Promise<EditResult>((resolve, reject) => {
        timer = setTimeout(() => {
          reject(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
        }, timeoutMs);
        fetch(url, { signal }).then(
          (img) => {
            if (!img.ok) {
              resolve({ ok: false, error: "Could not download the edit." });
              return;
            }
            img.arrayBuffer().then(
              (buf) => {
                const mime = img.headers.get("content-type") ?? "image/jpeg";
                resolve({
                  ok: true,
                  image: `data:${mime};base64,${Buffer.from(buf).toString("base64")}`,
                });
              },
              reject,
            );
          },
          reject,
        );
      });
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      if (name === "TimeoutError" || name === "AbortError") {
        return { ok: false, error: "xAI request timed out" };
      }
      return { ok: false, error: "Could not download the edit." };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
  return { ok: false, error: "Edit came back empty." };
}

/** After the edit call succeeded, the download's own error is the result. The 200 body is not one. */
export function finishEdit(got: EditResult): EditResult {
  if (!got.ok) return { ok: false, error: got.error };
  return got;
}

async function imagineEdit(
  prompt: string,
  url: string,
  size?: { resolution: "1k"; quality: "low" },
): Promise<EditResult> {
  if (!url) return { ok: false, error: "No image to edit." };
  const r = await xaiFetch("https://api.x.ai/v1/images/edits", {
    model: "grok-imagine-image-2.0",
    prompt,
    image: imageUrlPart(url),
    ...(size ? { resolution: size.resolution, quality: size.quality } : {}),
  });
  if (!r.ok) return { ok: false, error: r.error };
  const got = finishEdit(await imageFromEditJson(r.json));
  if (!got.ok) return { ok: false, error: got.error };
  return got;
}

const STATUS_TTL = 60_000;
let statusMemo: { t: number; v: { print: boolean; chat: boolean } } | null = null;
let clientStatus: { t: number; v: { print: boolean; chat: boolean } } | null = null;

export const aiStatus = createServerFn({ method: "GET" })
  .middleware([closetCaller])
  .handler(async ({ context }) => {
  /* Signed out: nothing, and nothing is memoized. The memo only ever holds a signed-in answer. */
  const gate = await callerGate(context, "aiStatus");
  if (!gate.ok) return { print: false, chat: false };
  if (statusMemo && Date.now() - statusMemo.t < STATUS_TTL) return statusMemo.v;
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) return { print: false, chat: false };
  let chat = false;
  let print = false;
  try {
    const res = await fetch("https://api.x.ai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const json = (await res.json()) as { data?: { id?: string }[] };
    const ids = (json.data ?? []).map((m) => m.id ?? "");
    chat = ids.some((id) => /grok-4/.test(id));
    print = ids.some((id) => /imagine/.test(id));
  } catch {
    /* ping below */
  }
  if (!chat) {
    const ping = await xaiFetch("https://api.x.ai/v1/chat/completions", {
      model: "grok-4.3",
      max_tokens: 1,
      messages: [{ role: "user", content: "ok" }],
    });
    chat = ping.ok;
  }
  const v = { print, chat };
  statusMemo = { t: Date.now(), v };
  return v;
});

/** Client cache — don’t RPC /v1/models on every tab. */
export async function readAiStatus(): Promise<{ print: boolean; chat: boolean }> {
  if (clientStatus && Date.now() - clientStatus.t < STATUS_TTL) return clientStatus.v;
  const v = await aiStatus();
  clientStatus = { t: Date.now(), v };
  return v;
}

const PRINT_PROMPT =
  "Product photograph of the SINGLE garment only. Keep the exact garment: color, fabric, stitching, hardware, logos, wear. Remove floor, walls, hangers, people, webpage chrome, prices, IDs, buttons, color swatches, text. Lay the garment (or pair of shoes) neatly on a solid #F4EFE6 paper, 4:5, garment filling ~80% of the frame, even light, no shadow theater. Do not invent a different item, brand, or color.";

/** Held jacket. Closed, on an invisible form. Not the phone photo with the hand painted out. */
export const HELD_JACKET_PROMPT =
  "Product photograph of this exact garment. Closed front, sleeves at the sides, as if on an invisible form. Not held open. Not a flat ghost of the lining. Remove the arm, the hand, the sleeve holding it, the hanger, the wall, and the floor. Keep this exact garment. Keep this exact jacket: suede or canvas, pockets, zipper, collar, color. Lay it on #F4EFE6. 4:5, garment filling ~80% of the frame, even light. No second garment, no model, no text. Do not invent a different item, brand, or color.";

export const HELD_JACKET_RETRY =
  "The last plate still showed a person. Fail if any skin remains.";

export const printGarment = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator(
    (input: {
      image: string;
      held?: boolean;
      retry?: boolean;
      category?: string;
      noun?: string;
      /** Opt-in Clean it up. 1K low, fidelity prompt, monthly cap. */
      cleanup?: boolean;
    }) => input,
  )
  .handler(async ({ data, context }): Promise<EditResult> => {
    const gate = await callerGate(context, "printGarment");
    if (!gate.ok) return { ok: false, error: gate.error };
    if (!process.env.XAI_API_KEY) return { ok: false, error: "Set XAI_API_KEY for catalog covers." };
    if (!data.image) return { ok: false, error: "No image to edit." };
    if (data.cleanup) {
      const { takeQuota } = await import("./auth/closet-caller.server");
      const { takeCleanupMonthFor } = await import("./auth/cleanup-cap.server");
      const ctx = context as {
        callerId?: string | null;
        sbToken?: string | null;
        callerEmail?: string | null;
      } | undefined;
      const callerId = ctx?.callerId ?? null;
      const token = ctx?.sbToken ?? null;
      const tier = callerAccessTier(callerId, ctx?.callerEmail ?? null, process.env);
      const allowedTier = tier === "beta" ? "beta" : "owner";
      return runCleanupPrint({
        callerId,
        takeDay: () => takeQuota(callerId ?? "", token, "cleanup", allowedTier),
        takeMonth: () => takeCleanupMonthFor(callerId, allowedTier),
        limitCopy: (sec) => limitMessageForTier(allowedTier, sec),
        edit: () =>
          imagineEdit(`${PRINT_PROMPT} ${CLEANUP_FIDELITY}`, data.image, cleanupEditFields()),
      });
    }
    const prompt = data.held
      ? heldCleanupPrompt({
          category: data.category,
          noun: data.noun,
          retry: Boolean(data.retry),
          jacketPrompt: HELD_JACKET_PROMPT,
          jacketRetry: HELD_JACKET_RETRY,
        })
      : PRINT_PROMPT;
    return imagineEdit(prompt, data.image);
  });

const CLASSIFY_PROMPT =
  'Return ONLY JSON: {"kind":"skip|garment|worn","reason":"short","boxes":[{"name":"Polo","category":"top","x":0.2,"y":0.12,"w":0.55,"h":0.32}]}. ' +
  "skip: food, pizza, meal, receipt, landscape, document, screenshot chrome with no clothing product, meme, pet as the subject, nothing wearable. " +
  "garment: exactly ONE clothing item or one pair of shoes — a product plate, a floor or chair flat-lay, a single hung piece, OR one garment in a hand, on a hanger, or held up to the camera. A hand and a hanger are not a second garment. No person wearing the clothes. A product plate has boxes empty. When the one garment is in a hand, on a hanger, or held up, kind is garment, return one box tight on the garment only (not the hand, the hanger, or the face), and the reason must say hand or hanger. If a hand, arm, skin, hanger, floor, or wall is visible, the reason must name that word. " +
  "worn: ONLY a person wearing clothes, OR two or more distinct garments in one frame (laid look, rail, pile). A hand and a hanger are not a garment. Return 2-6 boxes of real garments only. Each box is one garment: short chip name (Polo, Cords, Loafers), category top|bottom|outerwear|footwear|accessory, and x,y,w,h as fractions of the image (0-1). " +
  "NEVER a face, head, hand, arm, sleeve, hanger, or the person as a box. NEVER invent shoes, white mules, or extras that are not clearly visible. If only ONE garment is clearly visible and it is not in a hand or on a hanger, kind=garment with no boxes — do not invent a second. When it is in a hand or on a hanger, return that one tight box. Never \"Piece\".";

export type ClassifyScanResult =
  | ({ ok: true } & ScanClass)
  | { ok: false; error: string };

export const classifyScan = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { image: string }) => input)
  .handler(async ({ data, context }): Promise<ClassifyScanResult> => {
    const gate = await callerGate(context, "classifyScan");
    if (!gate.ok) return { ok: false, error: gate.error };
    if (!process.env.XAI_API_KEY) {
      return { ok: true, kind: "garment", reason: "no-key", pieces: [], boxes: [] };
    }
    const userContent = [
      { type: "image_url", image_url: { url: data.image } },
      { type: "text", text: CLASSIFY_PROMPT },
    ];
    for (const model of ["grok-4.3", "grok-4.5", "grok-4"] as const) {
      const r = await xaiFetch("https://api.x.ai/v1/chat/completions", {
        model,
        max_tokens: 500,
        temperature: 0,
        messages: [
          {
            role: "system",
            content:
              "You classify one photo for a clothes closet. JSON only. Never invent a garment that is not clearly in the photo. Never return a face or person as a box.",
          },
          { role: "user", content: userContent },
        ],
      });
      if (!r.ok) {
        if (r.status === 403 || r.status === 404 || r.status === 422) continue;
        return { ok: false, error: r.error };
      }
      const body = r.json as { choices?: { message?: { content?: string } }[] };
      const text = body.choices?.[0]?.message?.content ?? "";
      if (!text.trim()) continue;
      const parsed = parseScanClass(text);
      return { ok: true, ...parsed };
    }
    return { ok: false, error: "Could not classify." };
  });

export const GROUP_SCAN_PROMPT =
  'Return ONLY JSON: {"items":[{"box":{"x":0.1,"y":0.2,"w":0.3,"h":0.4},"name":"Navy knit","category":"top","subtype":"knit","colors":["navy"],"material":"wool","fit":"regular","length":"regular","cut":"regular","leg":"straight","weight":"mid","cues":["crew neck"],"count":1,"overlaps":false}]}. ' +
  "Up to 8 garments laid out in one photo, on a bed, a table, or the floor. Each item is one garment, or one pair of shoes. " +
  "box x,y,w,h are fractions of the frame from 0 to 1, tight on that garment. " +
  "category is top, bottom, outerwear, dress, footwear, or accessory. " +
  "fit is slim, regular, relaxed, or oversized. " +
  "length is cropped, regular, or long on tops, jackets and dresses. cut is fitted, regular, boxy, or oversized on those. " +
  "leg is slim, tapered, straight, or wide on bottoms. weight is light, mid, or heavy on knits and jackets. " +
  "cues are short visual phrases; no brand unless a label is legible. " +
  "overlaps is true when this garment touches another garment, else false. count is 1. " +
  "NEVER a face, head, hand, arm, sleeve, hanger, or the person as an item. NEVER invent a garment that is not clearly visible. " +
  'If nothing wearable is laid out, return {"items":[]}.';

/**
 * One vision call for a photo of several laid-out pieces. Boxes and tags together.
 * Same gate and vision bucket as classifyScan. No image edit.
 */
export const scanGroup = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { image?: unknown; wardrobe?: unknown }) => {
    const checked = groupImageInput(input?.image);
    if (!checked.ok) throw new Error(checked.error);
    const wardrobe = input?.wardrobe === "womens" || input?.wardrobe === "both" ? input.wardrobe : "mens";
    return { image: checked.image, wardrobe };
  })
  .handler(async ({ data, context }): Promise<GroupScanResult> => {
    const gate = await callerGate(context, "scanGroup");
    if (!gate.ok) return { ok: false, error: gate.error };
    if (!process.env.XAI_API_KEY) return { ok: false, error: "Couldn't read the pieces." };
    const messages = [
      {
        role: "system",
        content:
          "You split one photo of laid-out garments into separate pieces. JSON only. Never a face, hand, or hanger. Never invent a garment that is not clearly in the photo.",
      },
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url: data.image } },
          { type: "text", text: GROUP_SCAN_PROMPT + wardrobeTagSuffix(data.wardrobe) },
        ],
      },
    ];
    for (const model of ["grok-4.3", "grok-4.5", "grok-4"] as const) {
      const r = await xaiFetch("https://api.x.ai/v1/chat/completions", {
        model,
        max_tokens: 1800,
        temperature: 0,
        messages,
      });
      if (!r.ok) {
        if (r.status === 403 || r.status === 404 || r.status === 422) continue;
        return { ok: false, error: r.error };
      }
      const body = r.json as { choices?: { message?: { content?: string } }[] };
      const text = body.choices?.[0]?.message?.content ?? "";
      if (!text.trim()) return { ok: false, error: "Couldn't read the pieces." };
      return { ok: true, ...parseGroupScan(text) };
    }
    return { ok: false, error: "Couldn't read the pieces." };
  });

export const extractGarment = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { image: string; slot: ScanSlot | string; label: string }) => input)
  .handler(async ({ data, context }): Promise<EditResult> => {
    const gate = await callerGate(context, "extractGarment");
    if (!gate.ok) return { ok: false, error: gate.error };
    if (!process.env.XAI_API_KEY) {
      return { ok: false, error: "Set XAI_API_KEY to pull a garment off a look." };
    }
    const label = data.label.trim().slice(0, 80);
    const slot = String(data.slot ?? "").trim().slice(0, 24);
    if (!label) return { ok: false, error: "No garment to extract." };
    return imagineEdit(
      `Extract ONLY this one real garment from the photo: ${label} (${slot || "garment"}).
Product photograph of that SINGLE garment (or pair of shoes) laid neatly on solid #F4EFE6 paper, 4:5, filling ~80%.
Keep exact color, fabric, stitching, hardware, logos, wear.
No person, no face, no body, no mannequin, no other garments, no hangers, no room, no text.
Do not invent a garment that is not clearly visible. Do not invent white mules, white sneakers, or any shoes that are not in the photo.
If this piece is not clearly visible as its own item, leave the paper blank — do not substitute.`,
      data.image,
    );
  });

export const recolorCover = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { image: string; color: string }) => input)
  .handler(async ({ data, context }): Promise<EditResult> => {
    const gate = await callerGate(context, "recolorCover");
    if (!gate.ok) return { ok: false, error: gate.error };
    if (!process.env.XAI_API_KEY) return { ok: false, error: "Set XAI_API_KEY to recolor a cover." };
    const color = data.color.trim();
    if (!color) return { ok: false, error: "Pick a color first." };
    return imagineEdit(
      `This is the SAME garment. Change ONLY the fabric color to ${color}.
Keep cut, stitching, pockets, hardware, wrinkles, logos. Do not turn pants into a shirt.
Lay on #F4EFE6 paper, 4:5, fill ~80%. No extra garments, no model, no text.`,
      data.image,
    );
  });

export const describeCover = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { image: string; notes: string }) => input)
  .handler(async ({ data, context }): Promise<EditResult> => {
    const gate = await callerGate(context, "describeCover");
    if (!gate.ok) return { ok: false, error: gate.error };
    if (!process.env.XAI_API_KEY) {
      return { ok: false, error: "Set XAI_API_KEY to match a cover." };
    }
    const notes = data.notes.trim();
    if (!notes) return { ok: false, error: "Describe the make first." };
    return imagineEdit(
      `This is the SAME garment. Use the photo for fabric color and corduroy texture ONLY.
Joe's notes WIN. He says: ${notes}
REMOVE drawstring ties, hanging cords, elastic cuff, and jogger hem. They must be gone.
DRAW a Gurkha: extended waistband, side tabs/buckles, no belt loops as the story, flat hem.
Same brown corduroy. One pair on #F4EFE6 paper, 4:5, fill ~80%. No model, no extra garments.
If you leave hanging ties, you failed.`,
      data.image,
    );
  });

export const onMePreview = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { refImage: string; cutouts: string[]; pieces: string; tuck?: string }) => input)
  .handler(async ({ context }): Promise<EditResult> => {
    const gate = await callerGate(context, "onMePreview");
    if (!gate.ok) return { ok: false, error: gate.error };
    /* The chain is one onMePass per garment. This entry does not edit. */
    return { ok: false, error: "Preview dresses one garment at a time." };
  });

/** One garment on the current person image. The client chains passes. One quota unit, no retry. */
export const onMePass = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { personImage: string; garmentImage: string; prompt: string }) => input)
  .handler(async ({ data, context }): Promise<EditResult> => {
    const start = Date.now();
    const gate = await callerGate(context, "onMePass");
    if (!gate.ok) return { ok: false, error: gate.error };
    if (!process.env.XAI_API_KEY) return { ok: false, error: "Preview needs XAI_API_KEY on the server." };
    if (!data.personImage || !data.garmentImage) return { ok: false, error: "No photo to dress." };
    const r = await xaiFetch(
      IMAGINE_EDIT_URL,
      imagineEditBody(data.prompt, data.personImage, data.garmentImage),
      ONME_TIMEOUT_MS,
    );
    /* One line per pass: timing only, never the images, prompt or key. */
    console.info("onMePass", { ms: Date.now() - start, status: r.status });
    if (!r.ok) return { ok: false, error: r.error };
    const got = finishEdit(await imageFromEditJson(r.json, onMeDownloadMs(Date.now() - start)));
    if (!got.ok) return { ok: false, error: got.error };
    return got;
  });

function asFashnCategory(value: string): FashnCategory | null {
  switch (value) {
    case "tops":
    case "bottoms":
    case "one-pieces":
      return value;
    default:
      return null;
  }
}

/** One garment on the current person image. The client chains passes. Shoes are not sent. */
export const tryOnPass = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { modelImage: string; garmentImage: string; category: string }) => input)
  .handler(async ({ data, context }): Promise<TryOnPassResult> => {
    const start = Date.now();
    const done = (res: TryOnPassResult, status: string, polled: number): TryOnPassResult => {
      console.info("tryOnPass", { ms: Date.now() - start, status, polled });
      return res;
    };
    const gate = await callerGate(context, "tryOnPass");
    if (!gate.ok) return done({ ok: false, fallback: false, error: gate.error }, "gate", 0);
    const apiKey = process.env.FASHN_API_KEY;
    if (!apiKey) return done({ ok: false, fallback: true, error: "Try-on is unavailable." }, "no-key", 0);
    const category = asFashnCategory(data.category);
    if (!category || !data.modelImage || !data.garmentImage) {
      return done({ ok: false, fallback: true, error: "Try-on is unavailable." }, "error", 0);
    }
    const result = await runFashnPass({
      apiKey,
      modelImage: data.modelImage,
      garmentImage: data.garmentImage,
      category,
    });
    if (!result.ok) return done({ ok: false, fallback: true, error: "Try-on failed." }, "error", result.polled);
    return done({ ok: true, image: result.image }, "ok", result.polled);
  });

export function parseLookLine(text: string, valid: Set<string>): string[] {
  const m = text.match(/LOOK:\s*([^\n]+)/i);
  if (!m?.[1]) return [];
  return m[1]
    .split(/[,|\s]+/)
    .map((id) => id.trim())
    .filter((id) => id && valid.has(id));
}

/** One chat call for the stylist ask, aborted by the ask's own deadline. */
const stylistChat: ChatFn = async ({ model, messages, signal }) => {
  const r = await xaiFetch("https://api.x.ai/v1/chat/completions", { model, max_tokens: 400, temperature: 0.4, messages }, SERVER_DEADLINE_MS, signal);
  const body = r.json as { choices?: { message?: { content?: string } }[] } | null;
  return { ok: r.ok, text: body?.choices?.[0]?.message?.content ?? "", error: r.error };
};

/** The stylist composes the chapter. grok-4.5, no images, no second model. */
export const composeChapter = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { message: string }) => input)
  .handler(async ({ data, context }): Promise<
    { ok: true; looks: { ids: string[]; name: string; why: string }[] } | { ok: false; error: string }
  > => {
    const gate = await callerGate(context, "composeChapter");
    if (!gate.ok) return { ok: false, error: gate.error };
    const message = (data.message ?? "").trim();
    if (!message) return { ok: false, error: "empty" };
    const ask = async (prompt: string) => {
      const composed = await xaiFetch("https://api.x.ai/v1/chat/completions", {
        model: COMPOSE_MODEL,
        max_tokens: COMPOSE_MAX_TOKENS,
        temperature: COMPOSE_TEMPERATURE,
        messages: [
          { role: "system", content: COMPOSE_SYSTEM },
          { role: "user", content: prompt },
        ],
      });
      if (!composed.ok) {
        return {
          ok: false as const,
          error: composed.status === 403 ? "403" : composed.error || "compose",
          text: "",
        };
      }
      const body = composed.json as { choices?: { message?: { content?: string } }[] };
      return { ok: true as const, error: "", text: body.choices?.[0]?.message?.content ?? "" };
    };
    let turned = await ask(message);
    if (!turned.ok) return { ok: false, error: turned.error };
    let looks = turned.text.trim() ? parseCompose(turned.text) : null;
    if (!turned.text.trim() || !looks) {
      turned = await ask(message);
      if (!turned.ok) return { ok: false, error: turned.error };
      looks = turned.text.trim() ? parseCompose(turned.text) : null;
    }
    if (!looks) return { ok: false, error: "empty" };
    return { ok: true, looks };
  });

/** One chapter, one call. grok-4.5 only. No images. */
export const judgeChapter = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { rows: CriticRow[] }) => input)
  .handler(async ({ data, context }): Promise<
    { ok: true; keep: string[]; reject: string[]; why: string } | { ok: false; error: string }
  > => {
    const gate = await callerGate(context, "judgeChapter");
    if (!gate.ok) return { ok: false, error: gate.error };
    const rows = (data.rows ?? []).slice(0, CRITIC_MAX).map((row) => ({
      pieces: (row.pieces ?? []).map((piece) => ({
        id: piece.id,
        name: piece.name,
        category: piece.category,
        subtype: piece.subtype,
        colors: piece.colors ?? [],
      })),
    }));
    if (!rows.length) return { ok: false, error: "empty" };
    const judged = await xaiFetch("https://api.x.ai/v1/chat/completions", {
      model: "grok-4.5",
      max_tokens: 400,
      temperature: 0,
      messages: [
        { role: "system", content: CRITIC_SYSTEM },
        {
          role: "user",
          content: JSON.stringify({ rows }),
        },
      ],
    });
    if (judged.status === 403 || !judged.ok) {
      return { ok: false, error: judged.status === 403 ? "403" : judged.error || "critic" };
    }
    const body = judged.json as { choices?: { message?: { content?: string } }[] };
    const text = body.choices?.[0]?.message?.content ?? "";
    const verdict = parseCriticVerdict(text);
    if (!verdict) return { ok: false, error: "critic" };
    return { ok: true, ...verdict };
  });

export const askStylist = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator(
    (input: {
      prompt: string;
      closet?: string;
      context?: string;
      garments?: Garment[];
      weatherF?: number;
      taste?: TasteMemory;
      lockedIds?: string[];
      thread?: { role: "user" | "stylist"; text: string }[];
      page?: StylistPageContext;
      onScreenLooks?: { id: string; garmentIds: string[] }[];
    }) => input,
  )
  .handler(async ({ data, context }): Promise<StylistAskResult> => {
    const t0 = Date.now();
    const gate = await callerGate(context, "askStylist");
    const gateMs = Date.now() - t0;
    if (!gate.ok) return { ok: false, error: gate.error, phases: [{ phase: "gate", ms: gateMs }] };
    /* What he told the stylist, as the caller under RLS: the top eight by topic match, then recency.
       The read starts beside the prompt build (stylist-ask.ts) and is capped; a read that hangs or
       throws costs the answer nothing. */
    const loadNotes = async () => {
      const { loadActiveNotes } = await import("./stylist-notes/notes.server");
      return loadActiveNotes(context.callerId, context.sbToken);
    };
    const result = await askStylistCore(data, {
      chat: process.env.XAI_API_KEY ? stylistChat : null,
      loadNotes,
      deadlineMs: Math.max(0, SERVER_DEADLINE_MS - gateMs),
    });
    const phases = [{ phase: "gate", ms: gateMs }, ...result.phases];
    if (process.env.NODE_ENV !== "production") {
      console.debug(`[closet] askStylist ${result.ok ? result.source : "error"}: ${phasesLine(phases)}`);
    }
    return { ...result, phases };
  });

/** One sentence about layering. Off the ask path. A missing key skips it. */
export const trendLayer = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { now?: number }) => input)
  .handler(async ({ context }): Promise<{ ok: true; sentence: string } | { ok: false; skipped?: boolean }> => {
    const gate = await callerGate(context, "trendLayer");
    if (!gate.ok) return { ok: false, skipped: true };
    if (!process.env.XAI_API_KEY) return { ok: false, skipped: true };
    const r = await xaiFetch("https://api.x.ai/v1/chat/completions", {
      model: "grok-4.5",
      max_tokens: 60,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "One short sentence about layering clothes right now. No brand names. No emoji. No list.",
        },
        { role: "user", content: "Layering right now." },
      ],
    });
    if (!r.ok) return { ok: false };
    const body = r.json as { choices?: { message?: { content?: string } }[] };
    const sentence = (body.choices?.[0]?.message?.content ?? "").replace(/\s+/g, " ").trim();
    if (!sentence) return { ok: false };
    return { ok: true, sentence: sentence.slice(0, 180) };
  });
