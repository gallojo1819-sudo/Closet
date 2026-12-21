import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { derivedCategory } from "./garment-category.ts";
import { readCorrection, readGarment } from "./garment-read.ts";
import { isOnePiece } from "./one-piece.ts";
import { slotOf } from "./style.ts";
import { wearSlot } from "./stylist/jackets.ts";
import type { Category, Garment } from "./types.ts";

const KNOWN = ["top", "bottom", "outerwear", "dress", "footwear", "accessory"] as const;

function collect(dir: string): Garment[] {
  const out: Garment[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      out.push(...collect(path));
      continue;
    }
    if (!entry.name.endsWith(".json")) continue;
    const raw = JSON.parse(readFileSync(path, "utf8")) as unknown;
    const rows = Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object" && Array.isArray((raw as { garments?: unknown }).garments)
        ? (raw as { garments: unknown[] }).garments
        : [];
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const g = row as Partial<Garment>;
      if (typeof g.id !== "string" || typeof g.name !== "string" || typeof g.category !== "string") continue;
      out.push(g as Garment);
    }
  }
  return out;
}

/** Category from the word lists as they were before womenswear words were added. */
function legacyWords(text: string): Category | null {
  const t = text.toLowerCase();
  const footwear = /\b(shoes?|loafers?|mules?|sneakers?|trainers?|boots?|booties|oxfords? shoes?|derbys?|derbies|brogues?|sandals?|espadrilles?|slippers?)\b/.test(t);
  const bottom = /\b(pants?|chinos?|jeans?|trousers?|shorts?|cords?|corduroys|joggers?|sweatpants?|track pants?|gurkha)\b/.test(t);
  const outerWords = ["jacket", "blazer", "coat", "bomber", "chore", "field", "trucker", "trench", "overshirt"];
  const outer = outerWords.some((word) => t.includes(word));
  if (footwear && !bottom && !outer) return "footwear";
  if (bottom && !outer) return "bottom";
  if (/\b(hoodies?|sweatshirts?)\b/.test(t)) return "top";
  if (outer) return "outerwear";
  if (/\b(dress|gown)\b/.test(t)) return "dress";
  if (
    /\b(knits?|knitwear|sweaters?|cardigans?|crewnecks?|crew ?necks?|turtlenecks?|rollnecks?|jumpers?|pullovers?|merino|cashmere|cable|fleece|half[- ]?zips?|quarter[- ]?zips?|polos?|rugby|rugbys|shirts?|oxfords?|t-shirts?|tees?|henleys?|vests?|tanks?|blouses?|hoodies?|sweatshirts?|tops?)\b/.test(
      t,
    )
  ) {
    return "top";
  }
  if (/\b(belts?|scarf|scarves|hats?|caps?|beanies?|gloves?|bags?|ties?|socks?|watch|sunglasses|wallet)\b/.test(t)) return "accessory";
  return null;
}

const JACKET_WORD = /\b(jackets?|blazers?|coats?|bombers?|chore|field|trucker|trench)\b/;

/** slotOf before the womenswear word fill. */
function legacySlot(g: Garment): string | null {
  const piece = readGarment(g);
  const worn = wearSlot(piece);
  if (worn === "outer") return "outerwear";
  if (worn === "mid" || worn === "top") return "top";
  if (worn === "bottom") return "bottom";
  if (worn === "shoe") return "footwear";
  const blob = `${piece.subtype} ${piece.name} ${piece.notes ?? ""}`.toLowerCase();
  const footwear = /\b(shoes?|loafers?|mules?|sneakers?|boots?|booties)\b/.test(blob);
  const bottom = /\b(pants?|chinos?|jeans?|trousers?|shorts?)\b/.test(blob);
  const hoodieTop = /\b(hoodies?|sweatshirts?)\b/.test(blob);
  const jacketWord = JACKET_WORD.test(blob);
  const top =
    hoodieTop ||
    /\b(t-shirts?|tees?|shirts?|oxfords?|polos?|knits?|sweaters?|rugbys?|cardigans?|jumpers?|pullovers?|crewnecks?|henleys?|cable[- ]?knits?|fleece|quarter[- ]?zips?|zip[- ]?(up)?\s*(sweater|knit)?)\b/.test(blob);
  const outer = jacketWord || /\b(overshirts?|parkas?|puffers?|windbreakers?|anoraks?|shearlings?)\b/.test(blob);
  if (footwear && !bottom && !jacketWord) return "footwear";
  if (bottom && !jacketWord) return "bottom";
  if (hoodieTop) return "top";
  if (/\b(cardigans?|fleece|vests?)\b/.test(blob) || /zip[- ]?(up)?\s*(sweater|knit)/.test(blob)) return "top";
  if (jacketWord) return "outerwear";
  if (top) return "top";
  if (outer) return "outerwear";
  if (piece.category === "other") return null;
  if ((KNOWN as readonly string[]).includes(piece.category)) return piece.category;
  return null;
}

describe("one piece", () => {
  it("a dress, jumpsuit, or romper is one piece; a skirt and a blouse are not", () => {
    const dress = { category: "dress", name: "navy midi dress", subtype: "midi dress" } as Garment;
    const jumpsuit = { category: "other", name: "black jumpsuit", subtype: "" } as Garment;
    const skirt = { category: "other", name: "black midi skirt", subtype: "midi skirt" } as Garment;
    const blouse = { category: "other", name: "white blouse", subtype: "blouse" } as Garment;
    const heels = { category: "other", name: "black heels", subtype: "heels" } as Garment;
    assert.equal(isOnePiece(dress), true);
    assert.equal(isOnePiece(jumpsuit), true);
    assert.equal(isOnePiece(skirt), false);
    assert.equal(slotOf(jumpsuit), "dress");
    assert.equal(slotOf(skirt), "bottom");
    assert.equal(slotOf(blouse), "top");
    assert.equal(slotOf(heels), "footwear");
    assert.equal(derivedCategory(heels), "footwear");
    assert.equal(derivedCategory({ category: "top", name: "white blouse", subtype: "blouse" }), "top");
  });

  it("every fixture garment keeps the same slotOf and derivedCategory", () => {
    const garments = [
      ...collect(new URL("./stylist/__tests__/fixtures", import.meta.url).pathname),
      ...collect(new URL("./__fixtures__", import.meta.url).pathname),
    ];
    assert.ok(garments.length > 100, `fixture garments ${garments.length}`);
    const diffs: string[] = [];
    for (const g of garments) {
      const slot = slotOf(g);
      const legacy = legacySlot(g);
      if (slot !== legacy) diffs.push(`${g.id} slot ${legacy} -> ${slot} (${g.category} ${g.name})`);
      const derived = derivedCategory(g);
      const before = g.category === "other" ? (legacyWords(`${g.name} ${g.subtype ?? ""} ${g.notes ?? ""}`) ?? "other") : g.category;
      if (g.category !== "other" && derived !== g.category) {
        const corrected = derivedCategory(g);
        if (corrected !== derived) diffs.push(`${g.id} derived unstable`);
      }
      const corrected = g.id ? readCorrection(g.id) : undefined;
      const expectedDerived = corrected ? corrected.category : g.category === "other" ? before : g.category;
      if (derived !== expectedDerived) diffs.push(`${g.id} derived ${expectedDerived} -> ${derived} (${g.name})`);
      if (g.category !== "other" && derived !== g.category) {
        /* A photo correction may still rename a stored category. That path is unchanged. */
      }
    }
    assert.equal(diffs.length, 0, diffs.slice(0, 12).join("\n"));
  });
});
