import { canonicalize, type PaletteColor } from "./color.ts";
import { isOnePiece } from "./one-piece.ts";
import { daysIdle, housesOf, slotOf } from "./style.ts";
import type { Garment } from "./types.ts";

export type RackNote = {
  title: string;
  body: string;
  finishes: string[];
};

function blobOf(g: Garment): string {
  return `${g.subtype} ${g.name} ${g.material}`.toLowerCase();
}

function his(garments: Garment[]): Garment[] {
  return garments.filter((g) => !g.archived && !g.demo);
}

function colorsOf(g: Garment): PaletteColor[] {
  const out: PaletteColor[] = [];
  for (const c of g.colors) {
    const n = canonicalize(c);
    if (n && !out.includes(n)) out.push(n);
  }
  if (!out.length) {
    const b = `${g.name} ${g.subtype}`.toLowerCase();
    for (const p of [
      "navy",
      "light blue",
      "cream",
      "white",
      "ivory",
      "khaki",
      "olive",
      "brown",
      "burgundy",
      "maroon",
      "black",
    ] as const) {
      if (b.includes(p) && !out.includes(p)) out.push(p);
    }
  }
  return out;
}

function hasColor(g: Garment, ...names: PaletteColor[]): boolean {
  const cs = colorsOf(g);
  return names.some((n) => cs.includes(n));
}

type Wear = "top" | "bottom" | "footwear" | "outer";

function wearOf(g: Garment): Wear | null {
  const s = slotOf(g);
  if (s === "top" || s === "dress") return "top";
  if (s === "bottom") return "bottom";
  if (s === "footwear") return "footwear";
  if (s === "outerwear") return "outer";
  return null;
}

function isOxford(g: Garment): boolean {
  const b = blobOf(g);
  if (/knit|sweater|polo|hoodie|\btee\b|t-shirt|rugby/.test(b)) return false;
  return /oxford/.test(b);
}

function isKnit(g: Garment): boolean {
  return /knit|sweater|crewneck|pullover|merino|cashmere|cardigan|v-?neck/.test(blobOf(g));
}

function isLinenShirt(g: Garment): boolean {
  if (!/linen/.test(blobOf(g))) return false;
  return wearOf(g) === "top";
}

function isLoafer(g: Garment): boolean {
  return /loafer/.test(blobOf(g));
}

function isMule(g: Garment): boolean {
  return /mule/.test(blobOf(g));
}

function isSneaker(g: Garment): boolean {
  return /sneaker|trainer/.test(blobOf(g));
}

function isTrouser(g: Garment): boolean {
  return /trouser/.test(blobOf(g));
}

function isChino(g: Garment): boolean {
  return /chino/.test(blobOf(g));
}

function isCord(g: Garment): boolean {
  return /cord/.test(blobOf(g));
}

function isLeatherShoe(g: Garment): boolean {
  return isLoafer(g) || isMule(g);
}

function paleOxford(g: Garment): boolean {
  return isOxford(g) && hasColor(g, "white", "light blue", "ivory");
}

function pair(a: Garment, b: Garment): string {
  return `${a.name} + ${b.name}`;
}

const EVEN: RackNote = {
  title: "The rack is even",
  body: "Wear what’s sitting.",
  finishes: [],
};

/**
 * Stylist notes: missing type + color, why, which of HIS plates it finishes.
 * 3–6 when there are holes. No shop, no cart, no brand. No persist key.
 */
export function rackNotes(garments: Garment[]): RackNote[] {
  const pool = his(garments);
  if (!pool.length) return [];

  const notes: RackNote[] = [];
  const seen = new Set<string>();
  const push = (n: RackNote) => {
    if (notes.length >= 6) return;
    if (seen.has(n.title)) return;
    if (/navy knit/i.test(n.title)) return;
    seen.add(n.title);
    notes.push(n);
  };

  const tops = pool.filter((g) => wearOf(g) === "top");
  const bottoms = pool.filter((g) => wearOf(g) === "bottom");
  const shoes = pool.filter((g) => wearOf(g) === "footwear");
  const knits = tops.filter(isKnit);
  const oxfords = tops.filter(isOxford);
  const linens = tops.filter(isLinenShirt);
  const trousers = bottoms.filter(isTrouser);
  const chinos = bottoms.filter(isChino);
  const cords = bottoms.filter(isCord);
  const loafers = shoes.filter(isLoafer);
  const sneakers = shoes.filter(isSneaker);
  const leather = shoes.filter(isLeatherShoe);
  const creamTrousers = trousers.filter((g) => hasColor(g, "cream", "ivory"));
  const navyLoafers = loafers.filter((g) => hasColor(g, "navy"));
  const navyKnits = knits.filter((g) => hasColor(g, "navy"));
  const oliveKhakiBottoms = bottoms.filter((g) =>
    hasColor(g, "olive", "khaki", "forest"),
  );
  const dressLoafers = loafers.filter((g) =>
    hasColor(g, "brown", "chocolate", "tan", "camel", "burgundy", "wine", "maroon"),
  );
  const paleOx = oxfords.filter(paleOxford);
  const idle = pool.filter((g) => daysIdle(g) >= 21);
  const summer =
    pool.filter((g) => g.warmth <= 2).length >= 4 ||
    pool.some((g) => g.seasons.some((s) => /summer|spring/i.test(s))) ||
    pool.some((g) => {
      const hs = housesOf(g);
      return hs.includes("faloni") || hs.includes("fiveFourFive");
    });

  if (idle.length >= 5) {
    const names = [...idle]
      .sort((a, b) => daysIdle(b) - daysIdle(a))
      .slice(0, 3)
      .map((g) => g.name);
    push({
      title: "Wear what’s sitting",
      body: `${idle.length} pieces haven’t been out in three weeks. ${names.join(", ")}. Wear them before anything new.`,
      finishes: names,
    });
  }

  const dressedBottom =
    creamTrousers[0] ?? trousers[0] ?? chinos[0] ?? cords[0];
  const dressedShoe = navyLoafers[0] ?? leather[0];
  if (dressedBottom && dressedShoe && paleOx.length === 0) {
    const knit = knits[0];
    const navyOx = oxfords.find((g) => hasColor(g, "navy"));
    const extra = navyOx
      ? ` You already have the ${navyOx.name}; white or light blue is the one that finishes this.`
      : knit
        ? ` The ${knit.name} is doing the shirt’s job.`
        : "";
    push({
      title: "White oxford",
      body: `Tucked into the ${dressedBottom.name} with the ${dressedShoe.name} for a weekday. You have the bottom and the shoe.${extra}`,
      finishes: [pair(dressedBottom, dressedShoe)],
    });
  }

  if (trousers.length > 0 && leather.length === 0 && (knits.length > 0 || sneakers.length > 0)) {
    const t = trousers[0]!;
    const knit = knits[0];
    const sn = sneakers[0];
    const why = knit
      ? `Not another knit. The ${knit.name} already covers the top.`
      : "Not another trainer.";
    const shoeNow = sn ? ` ${sn.name} is the only shoe on them now.` : "";
    push({
      title: "Brown loafer",
      body: `The ${t.name} are waiting on leather. ${why}${shoeNow} Trousers like these don’t sit on a sneaker.`,
      finishes: [knit ? pair(t, knit) : t.name],
    });
  }

  if (cords.length > 0 && dressLoafers.length === 0 && sneakers.length > 0) {
    const c = cords[0]!;
    const sn = sneakers[0]!;
    if (!seen.has("Brown loafer")) {
      push({
        title: "Brown loafer",
        body: `The ${c.name} want brown or burgundy leather, not ${sn.name}. Cords don’t sit on a sneaker. You have the cords; the shoe is the hole.`,
        finishes: [c.name],
      });
    } else {
      push({
        title: "Burgundy loafer",
        body: `The ${c.name} want brown or burgundy leather. ${sn.name} is the only shoe on them now. Leather, not a trainer.`,
        finishes: [c.name],
      });
    }
  }

  if (navyKnits.length >= 4 && oliveKhakiBottoms.length === 0) {
    const k = navyKnits[0]!;
    const sh = leather[0] ?? sneakers[0];
    push({
      title: "Khaki chino",
      body: `${k.name} and the rest of the navy knits have no khaki or olive bottom — weekday is navy-on-navy. Earth tones sit better under navy. Not another navy knit.`,
      finishes: [sh ? pair(k, sh) : k.name],
    });
  }

  const heatBottom = creamTrousers[0] ?? bottoms.find((g) => g.warmth <= 2);
  if (
    linens.length === 0 &&
    knits.length > 0 &&
    heatBottom &&
    (summer || creamTrousers.length > 0)
  ) {
    const sh = leather[0] ?? sneakers[0];
    push({
      title: "Linen camp shirt",
      body: `Heat would put the ${heatBottom.name} with a linen camp collar, not a knit. The knits are doing that job now.`,
      finishes: [sh ? pair(heatBottom, sh) : heatBottom.name],
    });
  }

  if (!notes.length) return [EVEN];
  return notes.slice(0, 6);
}

/** What's Missing titles for a womenswear closet, in this order. rackNotes is unchanged. */
export const WOMENSWEAR_GAP_TITLES = [
  "White blouse or shirt",
  "Tailored blazer",
  "Classic flats or loafers",
  "Midi dress",
  "Tailored trousers",
  "Neutral trench or jacket",
] as const;

const NEUTRAL_WORD =
  /\b(neutral|beige|camel|tan|cream|ivory|black|grey|gray|navy|brown|olive|khaki|stone|sand)\b/;

function byId(a: Garment, b: Garment): number {
  return a.id.localeCompare(b.id);
}

function isBlouseOrShirt(g: Garment): boolean {
  const b = blobOf(g);
  if (/\b(t-?shirts?|tees?|sweatshirts?|hoodies?)\b/.test(b)) return false;
  return /\b(blouses?|shirts?|oxfords?|button[- ]?downs?|camisoles?|camis?)\b/.test(b);
}

function isWhitePiece(g: Garment): boolean {
  return hasColor(g, "white", "ivory");
}

function isSkirtPiece(g: Garment): boolean {
  return /\bskirts?\b/.test(blobOf(g));
}

function isTailoredTrouserPiece(g: Garment): boolean {
  const b = blobOf(g);
  if (/\b(jeans?|denim|chinos?|cords?|corduroy|sweatpants?|joggers?|skirts?|shorts?)\b/.test(b)) return false;
  return /\b(trousers?|slacks|dress pants?)\b/.test(b);
}

function isBlazerPiece(g: Garment): boolean {
  return /\b(blazers?|sport coats?)\b/.test(blobOf(g));
}

function isClassicShoe(g: Garment): boolean {
  const b = blobOf(g);
  if (/\bsandals?\b/.test(b)) return false;
  return /\b(loafers?|ballet flats?|flats?)\b/.test(b);
}

function isMidiDress(g: Garment): boolean {
  const b = blobOf(g);
  return /\bmidi\b/.test(b) && /\bdress(?:es)?\b/.test(b);
}

function isNeutralOuter(g: Garment): boolean {
  const b = `${blobOf(g)} ${g.colors.join(" ")}`.toLowerCase();
  if (/\b(blazers?|sport coats?)\b/.test(b)) return false;
  if (/\btrench(?:es| coat)?\b/.test(b)) return true;
  if (!/\b(jackets?|coats?)\b/.test(b)) return false;
  if (NEUTRAL_WORD.test(b)) return true;
  return hasColor(g, "black", "navy", "grey", "cream", "ivory", "brown", "olive", "khaki", "tan");
}

/**
 * Womenswear holes, in a fixed order, and only when a piece already owned would
 * wear the missing one. No oxford, no chino, no shop, no score. rackNotes stays
 * the menswear list.
 */
export function womenswearGaps(garments: Garment[]): RackNote[] {
  const pool = his(garments);
  if (!pool.length) return [];
  const tops = pool.filter((g) => wearOf(g) === "top" && !isOnePiece(g)).sort(byId);
  const bottoms = pool.filter((g) => wearOf(g) === "bottom").sort(byId);
  const shoes = pool.filter((g) => wearOf(g) === "footwear").sort(byId);
  const outers = pool.filter((g) => wearOf(g) === "outer").sort(byId);
  const dresses = pool.filter((g) => isOnePiece(g)).sort(byId);
  const skirts = bottoms.filter(isSkirtPiece);
  const trousers = bottoms.filter(isTailoredTrouserPiece);
  const blouses = tops.filter(isBlouseOrShirt);
  const shoe = shoes[0];
  const skirt = skirts[0];
  const trouser = trousers[0];
  const blouse = blouses[0];
  const dress = dresses[0];
  const notes: RackNote[] = [];

  const blouseBottom = skirt ?? trouser;
  if (blouses.filter(isWhitePiece).length === 0 && blouseBottom && shoe) {
    notes.push({
      title: "White blouse or shirt",
      body: `A white blouse or shirt finishes the ${blouseBottom.name} with the ${shoe.name}.`,
      finishes: [pair(blouseBottom, shoe)],
    });
  }

  if (outers.filter(isBlazerPiece).length === 0) {
    if (blouse && trouser) {
      notes.push({
        title: "Tailored blazer",
        body: `A tailored blazer finishes the ${blouse.name} with the ${trouser.name}.`,
        finishes: [pair(blouse, trouser)],
      });
    } else if (dress) {
      notes.push({
        title: "Tailored blazer",
        body: `A tailored blazer finishes the ${dress.name}.`,
        finishes: [dress.name],
      });
    }
  }

  const flatPartner = dress ?? skirt ?? trouser;
  if (shoes.filter(isClassicShoe).length === 0 && flatPartner) {
    notes.push({
      title: "Classic flats or loafers",
      body: `The ${flatPartner.name} wants classic flats or loafers.`,
      finishes: [flatPartner.name],
    });
  }

  if (dresses.filter(isMidiDress).length === 0 && shoe) {
    notes.push({
      title: "Midi dress",
      body: `A midi dress finishes with the ${shoe.name}.`,
      finishes: [shoe.name],
    });
  }

  if (trousers.length === 0 && blouse && shoe) {
    notes.push({
      title: "Tailored trousers",
      body: `Tailored trousers finish the ${blouse.name} with the ${shoe.name}.`,
      finishes: [pair(blouse, shoe)],
    });
  }

  if (outers.filter(isNeutralOuter).length === 0) {
    if (dress) {
      notes.push({
        title: "Neutral trench or jacket",
        body: `A neutral trench or jacket finishes the ${dress.name}.`,
        finishes: [dress.name],
      });
    } else if (tops[0] && bottoms[0]) {
      notes.push({
        title: "Neutral trench or jacket",
        body: `A neutral trench or jacket finishes the ${tops[0].name} with the ${bottoms[0].name}.`,
        finishes: [pair(tops[0], bottoms[0])],
      });
    }
  }

  return notes;
}

/**
 * The piece named first on the "Wear what's sitting" note, or null when that note is absent.
 * The note's text is unchanged. Two pieces with the same name resolve to the longer-idle one.
 */
export function sittingPieceId(garments: Garment[]): string | null {
  const note = rackNotes(garments).find((n) => n.title === "Wear what’s sitting");
  const name = note?.finishes[0];
  if (!name) return null;
  const hits = garments.filter((g) => !g.archived && g.name === name);
  hits.sort((a, b) => daysIdle(b) - daysIdle(a) || a.id.localeCompare(b.id));
  return hits[0]?.id ?? null;
}

export function rackLine(garments: Garment[]): string | null {
  const notes = rackNotes(garments);
  const n = notes[0];
  if (!n) return null;
  if (n.title === EVEN.title) return "The rack is even. Wear what’s sitting.";
  if (n.finishes[0]) return `${n.title} — ${n.finishes[0]}`;
  return n.title;
}

export function rackGaps(garments: Garment[]): string[] {
  return rackNotes(garments).map((n) =>
    n.finishes[0] ? `${n.title} — ${n.finishes[0]}` : n.title,
  );
}

/** One hole the current look still doesn’t fill, or null. */
export function lookMissing(
  pieces: Garment[],
  garments: Garment[],
): { title: string; finishes: string } | null {
  for (const n of rackNotes(garments)) {
    if (!n.finishes.length) continue;
    if (n.title === "Wear what’s sitting") continue;
    const t = n.title.toLowerCase();
    if (t.includes("oxford") && pieces.some(paleOxford)) continue;
    if (t.includes("loafer") && pieces.some(isLeatherShoe)) continue;
    if (
      t.includes("chino") &&
      pieces.some((g) => wearOf(g) === "bottom" && hasColor(g, "olive", "khaki", "forest"))
    ) {
      continue;
    }
    if (t.includes("linen") && pieces.some(isLinenShirt)) continue;
    return { title: n.title, finishes: n.finishes[0]! };
  }
  return null;
}
