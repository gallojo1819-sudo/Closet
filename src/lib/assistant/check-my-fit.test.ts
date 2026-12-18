/**
 * Check my fit: one vision call, a coaching JSON call, owned swaps, notes.
 * The model is scripted. No live xAI call and no closet write.
 */
import { describe, expect, it, vi } from "vitest";
import { DELETED_SNEAKERS } from "../stylist/deleted.ts";
import { emptyTaste, type TasteMemory } from "../taste.ts";
import type { StylistNote as Note } from "../stylist-notes/notes.ts";
import type { Garment } from "../types.ts";
import {
  CHECK_NOTES_MS,
  checkOutfitCore,
  parseSeen,
  type CheckOutfitDeps,
  type CheckOutfitInput,
  UNCLEAR_OBSERVED,
} from "./check-outfit.ts";
import { POSSIBLE_MIX } from "../outfit-check.ts";
import { CHECK_UNCLEAR_TEXT } from "../outfit-check-copy.ts";
import type { XaiPost } from "./xai-adapter.ts";

const IMAGE = "data:image/jpeg;base64,QUJDRA==";

function piece(partial: Pick<Garment, "id" | "name" | "category" | "subtype"> & Partial<Garment>): Garment {
  return {
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
    seasons: [],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    wornOn: [],
    archived: false,
    createdAt: "2026-10-01T00:00:00.000Z",
    ...partial,
  };
}

function seen(id: string | null, slot: string, what: string) {
  return { what, slot, id, confidence: "high" as const, worn: "n/a" as const, hem_below_outer: null, ...UNCLEAR_OBSERVED, fit: "unclear" };
}

function vision(payload: unknown) {
  return { choices: [{ message: { role: "assistant", content: JSON.stringify(payload) } }] };
}

function isVision(body: unknown): boolean {
  const messages = (body as { messages?: { content?: unknown }[] }).messages ?? [];
  return messages.some((m) => Array.isArray(m.content) && m.content.some((part) => (part as { type?: string }).type === "image_url"));
}

function inputOf(garments: Garment[], over: Partial<CheckOutfitInput> = {}): CheckOutfitInput {
  return {
    image: IMAGE,
    garments,
    mode: "fit",
    page: { route: "today", onScreenLookIds: [], occasion: "weekend", season: "summer", weatherF: 78 },
    weatherF: 78,
    taste: emptyTaste(),
    ...over,
  };
}

const NOTE: Note = {
  id: "n_fit",
  text: "Never tuck the flannel",
  kind: "never",
  topic: "flannel",
  source: "stated",
  createdAt: "2026-10-13T00:00:00.000Z",
  supersededAt: null,
  supersededBy: null,
};

describe("check my fit core", () => {
  it("parseSeen keeps observed fit and defaults an unknown value to unclear", () => {
    const pool = [piece({ id: "g_top", name: "Navy oxford", category: "top", subtype: "oxford" })];
    const parsed = parseSeen(
      JSON.stringify({
        seen: [
          {
            what: "Navy oxford",
            slot: "top",
            id: "g_top",
            confidence: "high",
            worn: "untucked",
            hem_below_outer: false,
            fit: "oversized",
            length: "long",
            sleeve: "rolled",
            pant_width: "nope-not-a-pant",
            break: "stacked",
            shoulder: "dropped",
            bulk_under_outer: "yes",
            outer_open: true,
            mix: "intentional high-low",
          },
          { what: "mystery", slot: "bottom", id: "g_top", confidence: "low", fit: "baggy" },
        ],
      }),
      pool,
    );
    const top = parsed?.matched.find((row) => row.slot === "top");
    expect(top?.fit).toBe("oversized");
    expect(top?.length).toBe("long");
    expect(top?.sleeve).toBe("rolled");
    expect(top?.break).toBe("stacked");
    expect(top?.shoulder).toBe("dropped");
    expect(top?.bulkUnderOuter).toBe("yes");
    expect(top?.outerOpen).toBe("yes");
    expect(top?.mix).toBe("intentional high-low");
    expect(top?.pantWidth).toBe("nope-not-a-pant");
    const bottom = parsed?.matched.find((row) => row.slot === "bottom");
    expect(bottom?.fit).toBe("unclear");
    expect(bottom?.sleeve).toBe("unclear");
  });

  it("loads stylist notes after the gate and puts them in the fit prompt", async () => {
    const order: string[] = [];
    const pool = [
      piece({ id: "g_top", name: "Navy oxford shirt", category: "top", subtype: "oxford" }),
      piece({ id: "g_bot", name: "Grey chinos", category: "bottom", subtype: "chino" }),
      piece({ id: "g_shoe", name: "Brown loafers", category: "footwear", subtype: "loafer", material: "leather" }),
    ];
    const bodies: unknown[] = [];
    const post: XaiPost = async (raw) => {
      bodies.push(raw);
      order.push(isVision(raw) ? "vision" : "text");
      if (isVision(raw)) {
        return {
          ok: true,
          json: vision({
            seen: [seen("g_top", "top", "Navy oxford shirt"), seen("g_bot", "bottom", "Grey chinos"), seen("g_shoe", "shoe", "Brown loafers")],
          }),
        };
      }
      return {
        ok: true,
        json: vision({
          works: ["The navy and grey balance."],
          layering: ["The collar can show."],
          fit: ["The sleeve is a normal length."],
          elevate: ["Leave it."],
          swaps: [],
        }),
      };
    };
    const loadNotes = vi.fn(async () => {
      order.push("notes");
      return [NOTE];
    });
    const deps: CheckOutfitDeps = {
      post,
      gate: async () => {
        order.push("gate");
        return { ok: true };
      },
      hasKey: true,
      loadNotes,
    };
    const res = await checkOutfitCore(inputOf(pool), deps);
    expect(res.ok).toBe(true);
    expect(loadNotes).toHaveBeenCalledTimes(1);
    expect(order[0]).toBe("gate");
    expect(order).toEqual(["gate", "notes", "vision", "text"]);
    expect(bodies.filter(isVision)).toHaveLength(1);
    const textCall = bodies.find((body) => !isVision(body));
    expect(JSON.stringify(textCall)).toContain("Never tuck the flannel");
    expect(CHECK_NOTES_MS).toBe(3000);
  });

  it("puts tasteProfile lines in the fit prompt beside the notes", async () => {
    const pool = [
      piece({ id: "g_top", name: "Navy oxford shirt", category: "top", subtype: "oxford" }),
      piece({ id: "g_bot", name: "Grey chinos", category: "bottom", subtype: "chino" }),
      piece({ id: "g_shoe", name: "Brown loafers", category: "footwear", subtype: "loafer", material: "leather" }),
    ];
    const taste: TasteMemory = {
      ...emptyTaste(),
      feedback: [
        { id: "a", ids: ["g_top"], signal: "like", source: "today", traits: ["loafer"], at: "2026-10-14T12:00:00.000Z" },
        { id: "b", ids: ["g_top"], signal: "like", source: "lookbook", traits: ["loafer"], at: "2026-10-15T12:00:00.000Z" },
      ],
    };
    const bodies: unknown[] = [];
    const post: XaiPost = async (raw) => {
      bodies.push(raw);
      if (isVision(raw)) {
        return {
          ok: true,
          json: vision({
            seen: [seen("g_top", "top", "Navy oxford shirt"), seen("g_bot", "bottom", "Grey chinos"), seen("g_shoe", "shoe", "Brown loafers")],
          }),
        };
      }
      return {
        ok: true,
        json: vision({
          works: ["The navy and grey balance."],
          layering: ["The collar can show."],
          fit: ["The sleeve is a normal length."],
          elevate: ["Leave it."],
          swaps: [],
        }),
      };
    };
    const res = await checkOutfitCore(inputOf(pool, { taste }), {
      post,
      gate: async () => ({ ok: true }),
      hasKey: true,
      loadNotes: async () => [NOTE],
    });
    expect(res.ok).toBe(true);
    const textCall = JSON.stringify(bodies.find((body) => !isVision(body)));
    expect(textCall).toContain("Never tuck the flannel");
    expect(textCall).toContain("What you tend to like");
    expect(textCall).toContain("likes loafers");
    expect(textCall).not.toMatch(/\bscore\b/i);
  });

  it("with no page season, fit mode uses the weather instead of a hardcoded fall", async () => {
    const pool = [
      piece({ id: "g_top", name: "White linen shirt", category: "top", subtype: "shirt", material: "linen", colors: ["white"], warmth: 1, seasons: ["summer"] }),
      piece({ id: "g_bot", name: "Stone shorts", category: "bottom", subtype: "shorts", colors: ["stone"], warmth: 1, seasons: ["summer"] }),
      piece({ id: "g_shoe", name: "Tan sandals", category: "footwear", subtype: "sandal", colors: ["tan"], warmth: 1, seasons: ["summer"] }),
      piece({ id: "g_coat", name: "Navy overcoat", category: "outerwear", subtype: "overcoat", material: "wool", warmth: 5, seasons: ["winter"] }),
    ];
    const bodies: unknown[] = [];
    const post: XaiPost = async (raw) => {
      bodies.push(raw);
      if (isVision(raw)) {
        return {
          ok: true,
          json: vision({
            seen: [
              seen("g_top", "top", "White linen shirt"),
              seen("g_bot", "bottom", "Stone shorts"),
              seen("g_shoe", "shoe", "Tan sandals"),
              seen("g_coat", "outer", "Navy overcoat"),
            ],
          }),
        };
      }
      return {
        ok: true,
        json: vision({
          works: ["Light cloth for a warm day."],
          layering: ["The coat is the miss."],
          fit: ["The photo is clear."],
          elevate: ["Leave the coat off."],
          swaps: [],
        }),
      };
    };
    const res = await checkOutfitCore(
      inputOf(pool, {
        page: { route: "today", onScreenLookIds: [], weatherF: 82 },
        weatherF: 82,
      }),
      { post, gate: async () => ({ ok: true }), hasKey: true, date: "2026-07-15" },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.hardMiss && res.hardMiss.length > 0).toBe(true);
  });

  it("does not read notes when the gate refuses", async () => {
    const loadNotes = vi.fn(async () => [NOTE]);
    const post: XaiPost = async () => {
      throw new Error("no post");
    };
    const res = await checkOutfitCore(inputOf([]), {
      post,
      gate: async () => ({ ok: false, error: "Too many requests." }),
      hasKey: true,
      loadNotes,
    });
    expect(res.ok).toBe(false);
    expect(loadNotes).not.toHaveBeenCalled();
  });

  it("coaches an unmatched piece without a shopping word and drops swaps that are not live", async () => {
    const keep = piece({ id: "g_keep", name: "Navy oxford", category: "top", subtype: "oxford" });
    const swapIn = piece({ id: "g_in", name: "Blue oxford", category: "top", subtype: "oxford" });
    const vetoed = piece({ id: "g_veto", name: "Grey hoodie", category: "top", subtype: "hoodie" });
    const deleted = piece({ id: DELETED_SNEAKERS[0], name: "White runner", category: "footwear", subtype: "runner" });
    const bottom = piece({ id: "g_bot", name: "Grey chinos", category: "bottom", subtype: "chino" });
    const shoe = piece({ id: "g_shoe", name: "Brown loafers", category: "footwear", subtype: "loafer", material: "leather" });
    const pool = [keep, swapIn, vetoed, deleted, bottom, shoe];
    const taste: TasteMemory = { ...emptyTaste(), vetoes: [{ kind: "piece", id: vetoed.id, source: "ask" }] };
    const post: XaiPost = async (raw) => {
      if (isVision(raw)) {
        return {
          ok: true,
          json: vision({
            seen: [seen(keep.id, "top", keep.name), seen(bottom.id, "bottom", bottom.name), seen(shoe.id, "shoe", shoe.name)],
            unmatched: ["green quilted vest"],
          }),
        };
      }
      return {
        ok: true,
        json: vision({
          works: ["The colours sit together."],
          layering: ["Leave the hem."],
          fit: ["The photo can't show the break."],
          elevate: ["Buy a navy overshirt at https://shop.example and score it 8/10. Wear the vest open."],
          swaps: [
            { outId: keep.id, inId: swapIn.id },
            { outId: "g_not_owned", inId: swapIn.id },
            { inId: "g_not_owned" },
            { inId: deleted.id },
            { inId: vetoed.id },
          ],
        }),
      };
    };
    const res = await checkOutfitCore(inputOf(pool, { taste }), { post, gate: async () => ({ ok: true }), hasKey: true });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.unmatched).toEqual(["green quilted vest"]);
    const text = [...(res.report?.elevate ?? []), res.text].join(" ");
    expect(text.toLowerCase()).toContain("vest");
    expect(text).not.toMatch(/\b(?:buy|shop|shopping|store|purchase)\b/i);
    expect(text).not.toMatch(/https?:|8\s*\/\s*10/);
    expect(res.report?.swaps).toEqual([{ outId: keep.id, inId: swapIn.id }]);
    expect(res.text).not.toContain("g_not_owned");
  });

  it("flags a streetwear and tailored mix as a possible mix and still fails linen with flannel", async () => {
    const mix = [
      piece({ id: "mix_top", name: "Navy oxford shirt", category: "top", subtype: "oxford", material: "cotton", warmth: 2 }),
      piece({ id: "mix_bot", name: "Grey wool trousers", category: "bottom", subtype: "trouser", material: "wool", warmth: 3, colors: ["grey"] }),
      piece({ id: "mix_shoe", name: "White runner", category: "footwear", subtype: "runner", material: "canvas", colors: ["white"] }),
    ];
    const linen = [
      piece({ id: "lin_top", name: "Pink linen shirt", category: "top", subtype: "shirt", material: "linen", colors: ["pink"], warmth: 2 }),
      piece({ id: "flan_bot", name: "Grey flannel trousers", category: "bottom", subtype: "trouser", material: "flannel", colors: ["grey"], warmth: 3 }),
      piece({ id: "loafer", name: "Brown loafers", category: "footwear", subtype: "loafer", material: "leather", colors: ["brown"] }),
    ];
    const answer = {
      works: ["It reads as one look."],
      layering: ["No extra layer."],
      fit: ["The proportions are ordinary."],
      elevate: ["Leave it."],
      swaps: [],
    };
    const run = async (pool: Garment[], over: Partial<CheckOutfitInput> = {}) => {
      const bodies: unknown[] = [];
      const post: XaiPost = async (raw) => {
        bodies.push(raw);
        if (isVision(raw)) {
          return {
            ok: true,
            json: vision({
              seen: pool.map((g) => seen(g.id, g.category === "footwear" ? "shoe" : g.category === "bottom" ? "bottom" : "top", g.name)),
            }),
          };
        }
        return { ok: true, json: vision(answer) };
      };
      const res = await checkOutfitCore(inputOf(pool, over), { post, gate: async () => ({ ok: true }), hasKey: true });
      return { res, bodies };
    };
    const mixed = await run(mix);
    expect(mixed.res.ok).toBe(true);
    if (!mixed.res.ok) return;
    expect(mixed.res.hardMiss).toBeUndefined();
    const mixPrompt = JSON.stringify(mixed.bodies.find((body) => !isVision(body)));
    expect(mixPrompt).toContain(POSSIBLE_MIX);
    const clash = await run(linen, {
      page: { route: "today", onScreenLookIds: [], occasion: "weekend", season: "fall", weatherF: 60 },
      weatherF: 60,
    });
    expect(clash.res.ok).toBe(true);
    if (!clash.res.ok) return;
    expect(clash.res.hardMiss && clash.res.hardMiss.length > 0).toBe(true);
    expect(clash.res.hardMiss).not.toBe(POSSIBLE_MIX);
    expect(JSON.stringify(clash.bodies.find((body) => !isVision(body)))).toContain(clash.res.hardMiss);
  });

  it("a thin photo does not take a second model call", async () => {
    let texts = 0;
    const post: XaiPost = async (raw) => {
      if (!isVision(raw)) texts += 1;
      return { ok: true, json: vision({ seen: [seen("g_top", "top", "Navy shirt")], unmatched: ["green quilted vest"] }) };
    };
    const pool = [piece({ id: "g_top", name: "Navy shirt", category: "top", subtype: "shirt" })];
    const res = await checkOutfitCore(inputOf(pool), { post, gate: async () => ({ ok: true }), hasKey: true });
    expect(texts).toBe(0);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.report?.fit.join(" ")).toContain(CHECK_UNCLEAR_TEXT);
    expect(res.unmatched).toEqual(["green quilted vest"]);
    expect(res.text).not.toMatch(/\bbuy\b/i);
  });
});
