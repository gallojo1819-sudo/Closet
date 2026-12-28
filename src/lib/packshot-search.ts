import { createServerFn } from "@tanstack/react-start";
import { callerGate, closetCaller } from "./auth/closet-caller.ts";
import {
  attachCitation,
  maySearchOfficial,
  orderedPackshots,
  packshotCandidates,
  packshotPlan,
  parsePackshotVerdict,
  responseCitations,
  responseText,
  searchBrand,
  uploadPackshotPlan,
  UNBRANDED_SUEDE_ID,
  visionRejects,
  type PackshotVerdict,
} from "./packshot.ts";
import { fetchPackshot } from "./packshot-fetch.ts";
import { parseSingleGarment, SINGLE_GARMENT_MS, singleGarmentQuestion } from "./single-garment.ts";

export type OfficialCover =
  | { ok: true; image: string; pageUrl: string; title: string }
  | { ok: false };

export type PlateJudge = { clean: boolean; why: string };

const PLATE_JUDGE_PROMPT =
  'Look only at the picture. Return ONLY JSON: {"clean":true,"why":""}. ' +
  "clean is false if a person, a face, a hand, an arm, skin, or a clothes hanger is still visible. " +
  "clean is true only when none of those are visible. " +
  "why is a few words, empty when clean. JSON only.";

const MATCH_PROMPT =
  "Image 1 is the closet photo. Image 2 is a downloaded product photograph. " +
  'Return ONLY JSON: {"same":false,"color":"match|different|unclear","pockets":"match|different|unclear","closure":"match|different|unclear","collar":"match|different|unclear","model":false}. ' +
  "color different means a different brown, or navy versus black. " +
  "pockets different means a different pocket count. " +
  "closure different means a zip versus buttons. " +
  "collar different means the collar is not the same. " +
  "model is true if image 2 shows a person, a mannequin, or a hand. " +
  "If you cannot see a detail, say unclear. Do not guess a match. JSON only.";

const UNREADABLE: PlateJudge = { clean: false, why: "unreadable" };

async function xaiPost(
  url: string,
  body: unknown,
  ms: number,
): Promise<{ ok: boolean; status: number; json: unknown }> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey) return { ok: false, status: 0, json: null };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: res.ok, status: res.status, json };
  } catch {
    return { ok: false, status: 0, json: null };
  }
}

function chatText(json: unknown): string {
  const body = json as { choices?: { message?: { content?: string | null } }[] };
  return body.choices?.[0]?.message?.content ?? "";
}

function parseJudge(text: string): PlateJudge {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return UNREADABLE;
  try {
    const o = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    if (typeof o.clean === "boolean") {
      return { clean: o.clean, why: typeof o.why === "string" ? o.why.slice(0, 80) : "" };
    }
    if ("hand" in o || "arm" in o || "hanger" in o) {
      const hand = o.hand === true;
      const arm = o.arm === true;
      const hanger = o.hanger === true;
      const why = [hand ? "hand" : "", arm ? "arm" : "", hanger ? "hanger" : ""]
        .filter(Boolean)
        .join(" ");
      return { clean: !(hand || arm || hanger), why };
    }
    return UNREADABLE;
  } catch {
    return UNREADABLE;
  }
}

/** clean:false when a person, face, hand, arm, skin, or hanger is visible. No JSON is not a cover. */
export const judgeHeldPlate = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { image: string }) => input)
  .handler(async ({ data, context }): Promise<PlateJudge> => {
    const gate = await callerGate(context, "judgeHeldPlate");
    if (!gate.ok) return UNREADABLE;
    if (!process.env.XAI_API_KEY || !data.image) return UNREADABLE;
    const messages = [
      {
        role: "user",
        content: [
          { type: "text", text: PLATE_JUDGE_PROMPT },
          { type: "image_url", image_url: { url: data.image } },
        ],
      },
    ];
    for (const model of ["grok-4.7", "grok-4.3"] as const) {
      const r = await xaiPost(
        "https://api.x.ai/v1/chat/completions",
        { model, temperature: 0, max_tokens: 80, messages },
        4000,
      );
      if (!r.ok) {
        if (r.status === 400 || r.status === 403 || r.status === 404 || r.status === 422) continue;
        return UNREADABLE;
      }
      const text = chatText(r.json).trim();
      if (!text) continue;
      return parseJudge(text);
    }
    return UNREADABLE;
  });

/** The wire shape of the single-garment answer. `settle` in single-garment.ts reads it loosely. */
export type SingleAnswer = { one: string; why: string };

const UNCHECKED: SingleAnswer = { one: "unclear", why: "unreadable" };

/**
 * The single-garment check: does the cut-out show exactly one {noun}? The answer feeds
 * `checkSingleGarment` (single-garment.ts), the only producer of the verdict `plateResultPatch`
 * needs. No key, no image, a refused call or no JSON is unclear, which the guard stamps busy.
 */
export const judgeSingleGarment = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator((input: { image: string; noun: string }) => input)
  .handler(async ({ data, context }): Promise<SingleAnswer> => {
    const gate = await callerGate(context, "judgeSingleGarment");
    if (!gate.ok) return UNCHECKED;
    if (!process.env.XAI_API_KEY || !data.image) return UNCHECKED;
    const messages = [
      {
        role: "user",
        content: [
          { type: "text", text: singleGarmentQuestion(data.noun) },
          { type: "image_url", image_url: { url: data.image } },
        ],
      },
    ];
    for (const model of ["grok-4.7", "grok-4.3"] as const) {
      const r = await xaiPost(
        "https://api.x.ai/v1/chat/completions",
        { model, temperature: 0, max_tokens: 80, messages },
        SINGLE_GARMENT_MS,
      );
      if (!r.ok) {
        if (r.status === 400 || r.status === 403 || r.status === 404 || r.status === 422) continue;
        return UNCHECKED;
      }
      const text = chatText(r.json).trim();
      if (!text) continue;
      return parseSingleGarment(text);
    }
    return UNCHECKED;
  });

async function searchOnce(
  query: string,
  brief: string,
  site: string | null,
  timeoutMs = 45000,
): Promise<unknown> {
  const tool: Record<string, unknown> = { type: "web_search", enable_image_search: true };
  if (site) tool.filters = { allowed_domains: [site] };
  else {
    tool.filters = {
      excluded_domains: ["pinterest.com", "pinimg.com", "medium.com", "blogspot.com", "tumblr.com"],
    };
  }
  const input = [
    {
      role: "user",
      content:
        `${brief}\nSearch this query exactly: ${query}\n` +
        'Return ONLY JSON: {"imageUrl":"","pageUrl":"","title":""}. ' +
        "imageUrl must be a direct image of this garment alone on a plain background. " +
        "Prefer the brand's own packshot, then Mr Porter, Nordstrom, Selfridges, or End. " +
        "No Pinterest, no blogs, no AI-image sites. No model, no mannequin, no hand. " +
        "If there is no such photograph, return empty strings. Do not invent a URL.",
    },
  ];
  const body = { model: "grok-4.7", input, tools: [tool] };
  let r = await xaiPost("https://api.x.ai/v1/responses", body, timeoutMs);
  if (!r.ok && (r.status === 400 || r.status === 422)) {
    r = await xaiPost(
      "https://api.x.ai/v1/responses",
      {
        model: "grok-4.7",
        input,
        tools: [{ type: "web_search", enable_image_search: true }],
      },
      timeoutMs,
    );
  }
  return r.ok ? r.json : null;
}

export async function compareToPhoto(
  photo: string,
  pack: string,
  timeoutMs = 25000,
): Promise<PackshotVerdict | null> {
  const messages = [
    {
      role: "user",
      content: [
        { type: "text", text: MATCH_PROMPT },
        { type: "image_url", image_url: { url: photo } },
        { type: "image_url", image_url: { url: pack } },
      ],
    },
  ];
  for (const model of ["grok-4.7", "grok-4.3"] as const) {
    const r = await xaiPost(
      "https://api.x.ai/v1/chat/completions",
      { model, temperature: 0, max_tokens: 180, messages },
      timeoutMs,
    );
    if (!r.ok) {
      if (r.status === 400 || r.status === 403 || r.status === 404 || r.status === 422) continue;
      return null;
    }
    const text = chatText(r.json).trim();
    if (!text) continue;
    return parsePackshotVerdict(text);
  }
  return null;
}

/**
 * One search. His photo is only for the match. 403 or an empty download is a miss.
 * No match returns ok:false so the caller can keep a plate. It does not fail the tile.
 */
export const findOfficialCover = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator(
    (input: {
      id?: string;
      brand: string;
      name: string;
      color: string;
      subtype: string;
      material: string;
      photo: string;
    }) => input,
  )
  .handler(async ({ data, context }): Promise<OfficialCover> => {
    const gate = await callerGate(context, "findOfficialCover");
    if (!gate.ok) return { ok: false };
    if (!maySearchOfficial(data.id, data.brand)) return { ok: false };
    const plan = packshotPlan(data);
    if (!plan || !data.photo) return { ok: false };
    const brief = [
      `Brand: ${data.brand}`,
      `Name: ${data.name}`,
      `Color: ${data.color}`,
      `Subtype: ${data.subtype}`,
      `Material: ${data.material}`,
    ].join("\n");
    const seen = new Set<string>();
    for (let i = 0; i < plan.queries.length; i++) {
      const query = plan.queries[i]!;
      const site = plan.site && (query.startsWith("site:") || i > 0) ? plan.site : null;
      const json = await searchOnce(query, brief, site);
      if (!json) continue;
      const ranked = orderedPackshots(
        attachCitation(packshotCandidates(responseText(json)), responseCitations(json)),
        data.brand,
      );
      for (const cand of ranked) {
        if (seen.has(cand.imageUrl)) continue;
        seen.add(cand.imageUrl);
        const image = await fetchPackshot(cand.imageUrl);
        if (!image) continue;
        if (visionRejects(await compareToPhoto(data.photo, image))) continue;
        return { ok: true, image, pageUrl: cand.pageUrl, title: cand.title };
      }
    }
    return { ok: false };
  });

const UPLOAD_WALL_MS = 25000;
const UPLOAD_SEARCH_MS = 8000;
const UPLOAD_FETCH_MS = 3000;
const UPLOAD_COMPARE_MS = 5000;
const UPLOAD_JUDGE_MS = 3000;
const UPLOAD_MAX_QUERIES = 2;
const UPLOAD_MAX_CANDIDATES = 3;

export async function judgePlateClean(image: string, ms: number): Promise<boolean> {
  if (!process.env.XAI_API_KEY || !image) return false;
  const messages = [
    {
      role: "user",
      content: [
        { type: "text", text: PLATE_JUDGE_PROMPT },
        { type: "image_url", image_url: { url: image } },
      ],
    },
  ];
  for (const model of ["grok-4.7", "grok-4.3"] as const) {
    const r = await xaiPost(
      "https://api.x.ai/v1/chat/completions",
      { model, temperature: 0, max_tokens: 80, messages },
      ms,
    );
    if (!r.ok) {
      if (r.status === 400 || r.status === 403 || r.status === 404 || r.status === 422) continue;
      return false;
    }
    const text = chatText(r.json).trim();
    if (!text) continue;
    return parseJudge(text).clean;
  }
  return false;
}

/**
 * Upload-path official cover. Brand optional. Whole call ≤ 25 s.
 * A miss is ok:false; the caller keeps today's cover.
 */
export const matchUploadCover = createServerFn({ method: "POST" })
  .middleware([closetCaller])
  .validator(
    (input: {
      id?: string;
      brand?: string;
      name: string;
      color: string;
      subtype: string;
      material: string;
      photo: string;
      cues?: string[];
    }) => input,
  )
  .handler(async ({ data, context }): Promise<OfficialCover> => {
    const started = Date.now();
    const left = () => UPLOAD_WALL_MS - (Date.now() - started);
    const gate = await callerGate(context, "matchUploadCover");
    if (!gate.ok) return { ok: false };
    if (!data.photo) return { ok: false };
    if (data.id === UNBRANDED_SUEDE_ID) return { ok: false };
    const plan = uploadPackshotPlan(
      {
        id: data.id,
        brand: data.brand,
        name: data.name,
        color: data.color,
        subtype: data.subtype,
        material: data.material,
        cues: data.cues,
      },
      data.cues ?? [],
    );
    if (!plan) return { ok: false };
    const brand = searchBrand(data.brand);
    const brief = [
      brand ? `Brand: ${brand}` : "Brand: unknown",
      `Name: ${data.name}`,
      `Color: ${data.color}`,
      `Subtype: ${data.subtype}`,
      `Material: ${data.material}`,
      data.cues?.length ? `Cues: ${data.cues.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    const seen = new Set<string>();
    let downloaded = 0;
    const queries = plan.queries.slice(0, UPLOAD_MAX_QUERIES);
    for (let i = 0; i < queries.length; i++) {
      if (left() < 2000) break;
      const query = queries[i]!;
      const site = plan.site && (query.startsWith("site:") || i > 0) ? plan.site : null;
      const json = await searchOnce(query, brief, site, Math.min(UPLOAD_SEARCH_MS, Math.max(1000, left() - 1000)));
      if (!json) continue;
      const ranked = orderedPackshots(
        attachCitation(packshotCandidates(responseText(json)), responseCitations(json)),
        brand,
      );
      for (const cand of ranked) {
        if (downloaded >= UPLOAD_MAX_CANDIDATES) break;
        if (left() < 2000) break;
        if (seen.has(cand.imageUrl)) continue;
        seen.add(cand.imageUrl);
        downloaded += 1;
        const image = await fetchPackshot(cand.imageUrl, {
          timeoutMs: Math.min(UPLOAD_FETCH_MS, Math.max(500, left() - 500)),
        });
        if (!image) continue;
        if (left() < 1500) break;
        if (visionRejects(await compareToPhoto(data.photo, image, Math.min(UPLOAD_COMPARE_MS, left() - 500)))) {
          continue;
        }
        if (left() < 1000) break;
        const clean = await judgePlateClean(image, Math.min(UPLOAD_JUDGE_MS, left() - 200));
        if (!clean) continue;
        return { ok: true, image, pageUrl: cand.pageUrl, title: cand.title };
      }
    }
    return { ok: false };
  });
