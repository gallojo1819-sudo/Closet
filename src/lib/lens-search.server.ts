/**
 * Server-only Lens lookup. The API key is read here and nowhere the browser loads.
 * Photos go to SerpAPI only as a multipart upload. Image bytes are not logged.
 * A miss, a missing key, or a quota refusal returns brands the caller already has, or none.
 */
import { compareToPhoto, judgePlateClean } from "./packshot-search.ts";
import { fetchPackshot } from "./packshot-fetch.ts";
import { visionRejects } from "./packshot.ts";
import { parseSingleGarment, singleGarmentQuestion } from "./single-garment.ts";
import {
  LENS_MIN_EDGE,
  dataUrlLongEdge,
  runLensLookup,
  type LensCandidate,
  type LensLookup,
} from "./lens-search.ts";
import { takeLensMonthFor } from "./auth/lens-cap.server.ts";
import { tierOfContext, type CallerContext } from "./auth/closet-caller.ts";

export type LensCoverHit = {
  ok: true;
  image: string;
  pageUrl: "";
  title: string;
  brands: string[];
};

export type LensCoverMiss = {
  ok: false;
  brands: string[];
  reason: "miss" | "quota" | "no-key" | "error";
};

const WATERMARK_PROMPT =
  'Look only at the picture. Return ONLY JSON: {"watermark":false}. ' +
  "watermark is true if a logo overlay, a price, a shop name, or a caption is printed on the photo. JSON only.";

function readKey(): string {
  return process.env.SERPAPI_API_KEY ?? "";
}

async function xaiAsk(prompt: string, image: string, ms: number): Promise<string> {
  const apiKey = process.env.XAI_API_KEY;
  if (!apiKey || !image) return "";
  try {
    const res = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "grok-4.7",
        temperature: 0,
        max_tokens: 80,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: image } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(ms),
    });
    if (!res.ok) return "";
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return json.choices?.[0]?.message?.content ?? "";
  } catch {
    return "";
  }
}

async function oneGarment(image: string, noun: string): Promise<boolean> {
  const text = await xaiAsk(singleGarmentQuestion(noun), image, 4000);
  if (!text) return false;
  return parseSingleGarment(text).one === "yes";
}

async function noWatermark(image: string): Promise<boolean> {
  const text = await xaiAsk(WATERMARK_PROMPT, image, 3000);
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return false;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as { watermark?: unknown };
    return parsed.watermark === false;
  } catch {
    return false;
  }
}

async function acceptStudio(
  photo: string,
  candidate: LensCandidate,
  noun: string,
): Promise<string | null> {
  if (!candidate.imageUrl) return null;
  const image = await fetchPackshot(candidate.imageUrl, { timeoutMs: 3000 });
  if (!image) return null;
  if (dataUrlLongEdge(image) < LENS_MIN_EDGE) return null;
  if (visionRejects(await compareToPhoto(photo, image, 5000))) return null;
  if (!(await judgePlateClean(image, 3000))) return null;
  if (!(await oneGarment(image, noun))) return null;
  if (!(await noWatermark(image))) return null;
  return image;
}

export async function runLensVisual(
  data: { photo: string; noun?: string },
  context: Partial<CallerContext> | null | undefined,
): Promise<LensCoverHit | LensCoverMiss> {
  const key = readKey();
  if (!key) return { ok: false, brands: [], reason: "no-key" };
  const tier = tierOfContext(context);
  if (tier === "denied") return { ok: false, brands: [], reason: "quota" };
  const month = takeLensMonthFor(context?.callerId ?? null, tier === "beta" ? "beta" : "owner");
  if (!month.ok) return { ok: false, brands: [], reason: "quota" };
  const lookup: LensLookup = await runLensLookup(data.photo, { apiKey: key });
  if (!lookup.ok) return { ok: false, brands: lookup.brands, reason: lookup.reason };
  const noun = (data.noun ?? "garment").slice(0, 40) || "garment";
  for (const candidate of lookup.candidates) {
    const image = await acceptStudio(data.photo, candidate, noun);
    if (!image) continue;
    return {
      ok: true,
      image,
      pageUrl: "",
      title: candidate.title,
      brands: lookup.brands,
    };
  }
  return { ok: false, brands: lookup.brands, reason: "miss" };
}
