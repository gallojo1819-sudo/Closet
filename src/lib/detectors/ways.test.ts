import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import library from "./library.json" with { type: "json" };
import platesFile from "../stylist/__tests__/fixtures/plates-2026-09-30.json" with { type: "json" };
import {
  cellLooks,
  detectorTitle,
  maxDisjoint,
  renderedSectionLooks,
  sharedDetector,
  twinGroups,
  visibleDetectors,
  wayChipVisible,
  wayFirstRow,
  type Way,
} from "../detectors.ts";
import { cardTag } from "../look.ts";
import { buildReshuffleRow, realWeekLooks } from "../lookbook.ts";
import { slotOf } from "../style.ts";
import { slotPieces } from "../stylist/jackets.ts";
import type { Garment, Look, Occasion, Season } from "../types.ts";

type Raw = {
  id: string;
  name?: string | null;
  category?: string;
  subtype?: string;
  material?: string;
  colors?: string[];
  brand?: string;
  fit?: string | null;
  warmth?: number;
  archived?: boolean;
  tombstone?: boolean;
};

function garment(p: Raw): Garment {
  const fit = p.fit === "slim" || p.fit === "relaxed" || p.fit === "regular" ? p.fit : undefined;
  return {
    id: p.id,
    name: p.name ?? "",
    category: (p.category ?? "top") as Garment["category"],
    subtype: p.subtype ?? "",
    colors: p.colors ?? [],
    material: p.material ?? "",
    brand: p.brand ?? "",
    notes: "",
    formality: 3,
    warmth: Math.min(5, Math.max(1, p.warmth ?? 3)) as Garment["warmth"],
    seasons: [],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    wornOn: [],
    ...(fit ? { fit } : {}),
    archived: false,
    createdAt: "2026-09-30T00:00:00.000Z",
  };
}

const GONE = new Set<string>(platesFile.deleted_garments as string[]);
const RACK: Garment[] = (platesFile.plates as Raw[])
  .filter((p) => p.id && !p.tombstone && !p.archived && !GONE.has(p.id))
  .map(garment);
const BY = new Map(RACK.map((g) => [g.id, g]));

const OCCASIONS: { id: Occasion; label: string }[] = [
  { id: "weekday", label: "Weekday" },
  { id: "out", label: "Out" },
  { id: "weekend", label: "Weekend" },
  { id: "comfy", label: "Comfy" },
  { id: "travel", label: "Travel" },
];
const SEASONS: { id: Season; label: string }[] = [
  { id: "spring", label: "Spring" },
  { id: "summer", label: "Summer" },
  { id: "fall", label: "Fall" },
  { id: "winter", label: "Winter" },
];
const TEMPS: (number | undefined)[] = [undefined, 73];

/* What a true look is, in plain words on the plate. Not the cell phrases. */
const said = (g: Garment) => `${g.name} ${g.subtype} ${g.material}`.toLowerCase();
const tops = (look: Garment[]) => look.filter((g) => g.category === "top");
const bottoms = (look: Garment[]) => look.filter((g) => g.category === "bottom");
const shoes = (look: Garment[]) => look.filter((g) => g.category === "footwear");
const outers = (look: Garment[]) => look.filter((g) => g.category === "outerwear");

function chunky(g: Garment): boolean {
  const t = said(g);
  if (/cable|chunky/.test(t)) return true;
  return /sweater|knit/.test(t) && !/polo|shirt/.test(t) && (g.warmth >= 4 || g.fit === "relaxed");
}

function fineKnit(g: Garment): boolean {
  const t = said(g);
  return (
    /knit|sweater|polo|merino|cashmere/.test(t) &&
    !/hoodie|sweatshirt|fleece|t-shirt|\btee\b/.test(t) &&
    !chunky(g)
  );
}

function navy(g: Garment): boolean {
  return /navy/.test(g.name.toLowerCase()) || g.colors.some((c) => /navy/.test(c.toLowerCase()));
}

/** Why this look does not belong under this way, or null when it does. */
function misfile(wayId: string, look: Garment[]): string | null {
  switch (wayId) {
    case "7":
      if (!tops(look).some((g) => /henley/.test(said(g)))) return "no henley";
      if (!bottoms(look).some((g) => /jean|denim/.test(said(g)))) return "no denim";
      return null;
    case "2": {
      const hits = [
        tops(look).some((g) => /oxford|button-down|button down/.test(said(g)) && !/cable/.test(said(g))),
        bottoms(look).some((g) => /chino/.test(said(g))),
        outers(look).some((g) => /blazer|sport ?coat/.test(said(g)) && navy(g)),
      ].filter(Boolean).length;
      return hits < 2 ? `${hits} of oxford, chino, navy blazer` : null;
    }
    case "6": {
      const body = tops(look);
      const knits = body.filter(fineKnit);
      const shirts = body.filter((g) => !fineKnit(g) && /shirt|oxford|button/.test(said(g)));
      if (!knits.length || knits.length + shirts.length !== body.length) return "a top is not a fine knit";
      if (!shoes(look).some((g) => /suede/.test(said(g)) && /loafer/.test(said(g)))) return "no suede loafer";
      return null;
    }
    case "3":
      if (!bottoms(look).some((g) => /cord/.test(said(g)))) return "no cords";
      if (!tops(look).some((g) => /gingham|fair isle|diamond|cable/.test(said(g)))) return "no country top";
      return null;
    case "8":
      return look.some((g) => /linen/.test(said(g))) ? null : "no linen";
    case "9": {
      /* C6: the winter cell also reads a solid knit, a wool trouser, and a dark suede loafer or boot. */
      const hits = [
        tops(look).some((g) => /cashmere|merino|fine knit|crew|zip|collar/.test(said(g)) && /knit|sweater|wool|cashmere/.test(said(g)) && !/cable|chunky|hoodie|fleece/.test(said(g))),
        bottoms(look).some((g) => /flannel|wool/.test(said(g)) && /trouser|pant/.test(said(g))),
        shoes(look).some((g) => /suede/.test(said(g)) && /loafer|boot/.test(said(g)) && /brown|chocolate|navy|black|dark/.test(said(g))),
      ].filter(Boolean).length;
      return hits < 2 ? `${hits} of knit, wool trouser, dark suede` : null;
    }
    case "10":
      if (!shoes(look).some((g) => /sneaker/.test(said(g)))) return "no sneaker";
      if (!bottoms(look).some((g) => /jean|chino|denim/.test(said(g)))) return "no jean or chino";
      return null;
    case "15":
      if (![...tops(look), ...outers(look)].some((g) => /fleece|quilt/.test(said(g)))) return "no fleece";
      if (!shoes(look).some((g) => /sneaker/.test(said(g)))) return "no sneaker";
      return null;
    case "12": {
      /* The cell's own words (cells.ts): a print is print, jacquard, paisley or pattern, a top may be a rich texture, and a plain bottom carries no print or graphic. */
      const prints = look.filter((g) => /print|jacquard|paisley|pattern|textur|embroider|resort/.test(said(g))).length;
      if (bottoms(look).some((g) => /print|jacquard|paisley|graphic/.test(said(g)))) return "printed bottom";
      return prints === 1 ? null : `${prints} prints`;
    }
    case "14":
      if (!bottoms(look).some((g) => /black|distressed|denim|jean|washed|frayed|worn/.test(said(g)))) return "no worn-in jean";
      if (!shoes(look).some((g) => /chelsea|boot|suede|sneaker/.test(said(g)))) return "no chelsea, boot or worn sneaker";
      return null;
    case "1":
      if (!bottoms(look).some((g) => /denim|jean|selvedge|chino/.test(said(g)))) return "no denim or work chino";
      if (!shoes(look).some((g) => /boot/.test(said(g)))) return "no boot";
      return null;
    case "4":
      if (!bottoms(look).some((g) => /suit|pinstripe|tailored|wool|trouser/.test(said(g)))) return "no tailored trouser";
      if (!shoes(look).some((g) => /loafer|derby|oxford|calf|dress/.test(said(g)))) return "no dress shoe";
      return null;
    default:
      throw new Error(`unchecked way ${wayId}`);
  }
}

const TODAY = "2026-10-08"; // America/New_York calendar day for drawSeed / todayNY pins

function waysAt(occasion: Occasion, season: Season, weatherF?: number): Way[] {
  return visibleDetectors(RACK, { occasion, season, color: null, weatherF, today: TODAY });
}

function names(look: Garment[]): string {
  return look.map((g) => g.name).join(" / ");
}

const key = (ids: string[]) => [...ids].sort().join("|");

function pick(...ids: string[]): Garment[] {
  return ids.map((id) => {
    const g = BY.get(id);
    assert.ok(g, `fixture lost ${id}`);
    return g;
  });
}

async function renderSections(props: Record<string, unknown>): Promise<string> {
  const ts = await import("typescript");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const src = readFileSync(
    new URL("../../components/closet/detector-sections.tsx", import.meta.url),
    "utf8",
  );
  let js = ts.transpileModule(src, {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
    fileName: "detector-sections.tsx",
  }).outputText;
  const detectorsHref = new URL("../detectors.ts", import.meta.url).href;
  const jsxHref = import.meta.resolve("react/jsx-runtime");
  const collageHref = new URL("../look-collage.ts", import.meta.url).href;
  const dir = mkdtempSync(join(tmpdir(), "ways-"));
  const lay = join(dir, "look-collage.mjs");
  writeFileSync(
    lay,
    `import { jsx, jsxs } from ${JSON.stringify(jsxHref)};
export function LookCollage({ pieces = [] }) {
  return jsxs("div", {
    "data-collage": "",
    children: pieces.map((g) => jsx("span", { children: g.name }, g.id)),
  });
}
`,
  );
  const rack = join(dir, "rack.mjs");
  writeFileSync(
    rack,
    `import { jsx } from ${JSON.stringify(jsxHref)};
export function PlateRack({ label, children }) {
  return jsx("div", { "data-plate-rack": label, children });
}
`,
  );
  js = js.replaceAll(`from "@/components/closet/look-collage"`, `from ${JSON.stringify(pathToFileURL(lay).href)}`);
  js = js.replaceAll(`from "@/components/closet/plate-rack"`, `from ${JSON.stringify(pathToFileURL(rack).href)}`);
  js = js.replaceAll(`from "@/lib/detectors"`, `from ${JSON.stringify(detectorsHref)}`);
  js = js.replaceAll(`from "@/lib/look-collage"`, `from ${JSON.stringify(collageHref)}`);
  js = js.replaceAll(`from "react/jsx-runtime"`, `from ${JSON.stringify(jsxHref)}`);
  const file = join(dir, "detector-sections.mjs");
  writeFileSync(file, js);
  try {
    const mod = await import(pathToFileURL(file).href);
    return renderToStaticMarkup(createElement(mod.DetectorSections, { garments: [], ...props }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("a way holds only looks with that way's pieces", () => {
  for (const weatherF of TEMPS) {
    for (const season of SEASONS) {
      for (const occasion of OCCASIONS) {
        const ways = waysAt(occasion.id, season.id, weatherF);
        const counts =
          ways
            .filter((way) => !way.usual)
            .map((way) => `${way.title} ${(way.looks[occasion.id] ?? []).length}`)
            .join(", ") || "Your usual";
        const at = `${occasion.label} · ${season.label} · ${weatherF === undefined ? "no weather" : `${weatherF}°F`}`;
        it(`${at}: ${counts}`, () => {
          const wrong: string[] = [];
          for (const way of ways) {
            if (way.usual) continue;
            const looks = way.looks[occasion.id] ?? [];
            assert.ok(looks.length >= 1, `${way.title} shows with no look`);
            assert.ok(looks.length <= 5);
            for (const look of looks) {
              assert.ok(look.length >= 3);
              const why = misfile(way.id, look);
              if (why) wrong.push(`${way.title}: ${names(look)} (${why})`);
            }
          }
          assert.deepEqual(wrong, []);
        });
      }
    }
  }
});

/*
 * Slots are counted the way This week and legality count them: slotPieces. A "mid" is a second
 * top stacked on the first. The denim overshirt is dual-use by classification: a top alone, the
 * outer when it sits over another top. slotOf alone would call that two tops.
 */
/** A shirt under a knit, or a blazer under a casual outer, is the one mid a cold card may add. */
function stackedOk(ps: { top?: Garment; mid?: Garment; outer?: Garment }): boolean {
  if (!ps.mid) return true;
  const said = (g?: Garment) => `${g?.subtype ?? ""} ${g?.name ?? ""}`.toLowerCase();
  const upper = [said(ps.top), said(ps.mid)];
  const shirt = upper.some((b) => /shirt|oxford|button/.test(b));
  const knit = upper.some((b) => /knit|sweater|zip/.test(b));
  const coat = upper.some((b) => /blazer|sport/.test(b));
  const cover = /jacket|coat/.test(said(ps.outer));
  return (shirt && knit) || (coat && cover);
}

describe("a way look is one top, one bottom, one shoe, at most one outer; summer shirts sit out fall and winter", () => {
  const VARSITY = "g_j5og5jmzh5tx";
  const SUMMER_SHIRTS = ["g_zh2l854ghu1t", "g_lqf1mrlsure9", "g_jkj2nzfzpf1o"];
  for (const id of [VARSITY, ...SUMMER_SHIRTS]) assert.ok(BY.has(id), `fixture lost ${id}`);
  const cold: { occasion: Occasion; season: Season }[] = (["weekday", "weekend", "out"] as const).flatMap((occasion) =>
    (["fall", "winter"] as const).map((season) => ({ occasion, season })),
  );
  for (const { occasion, season } of cold) {
    const at = `${occasion} · ${season}`;
    it(`${at}: every way look is one of each slot, the varsity is a top, no summer shirt`, () => {
      const wrong: string[] = [];
      for (const way of waysAt(occasion, season)) {
        if (way.usual) continue;
        for (const look of way.looks[occasion] ?? []) {
          const ps = slotPieces(look);
          const bottoms = look.filter((g) => slotOf(g) === "bottom").length;
          const shoes = look.filter((g) => slotOf(g) === "footwear").length;
          const outers = look.filter((g) => slotOf(g) === "outerwear").length;
          if (!ps.top || !stackedOk(ps) || !ps.bottom || !ps.shoe || bottoms !== 1 || shoes !== 1 || outers > 1) {
            const stacked = [ps.top, ps.mid].filter(Boolean).length;
            wrong.push(`${way.title}: ${names(look)} (${stacked} top, ${bottoms} bottom, ${shoes} shoe, ${outers} outer)`);
          }
          if (look.some((g) => g.id === VARSITY && slotOf(g) !== "top")) wrong.push(`${way.title}: varsity is not a top`);
          for (const g of look) if (SUMMER_SHIRTS.includes(g.id)) wrong.push(`${way.title}: ${g.name} in ${at}`);
        }
      }
      assert.deepEqual(wrong, []);
    });

    it(`${at}: no This week card wears a summer shirt or the varsity as its outer`, () => {
      const row = realWeekLooks(buildReshuffleRow(RACK, occasion, { season, cap: 8, salt: 1, today: TODAY }));
      assert.ok(row.length >= 3, `${at}: ${row.length} cards`);
      const wrong: string[] = [];
      for (const look of row) {
        const pieces = look.garmentIds.map((id) => BY.get(id)).filter((g): g is Garment => Boolean(g));
        for (const g of pieces) {
          if (SUMMER_SHIRTS.includes(g.id)) wrong.push(`${look.name}: ${g.name}`);
          if (g.id === VARSITY && slotOf(g) !== "top") wrong.push(`${look.name}: varsity is not a top`);
        }
        const ps = slotPieces(pieces);
        const outers = pieces.filter((g) => slotOf(g) === "outerwear").length;
        if (!ps.top || !stackedOk(ps) || !ps.bottom || !ps.shoe || outers > 1) {
          wrong.push(`${look.name}: ${[ps.top, ps.mid].filter(Boolean).length} top, ${outers} outer`);
        }
      }
      assert.deepEqual(wrong, []);
    });
  }
});

describe("a short way is shown short", () => {
  const HENLEY = "g_m7bg5j5z10wc";
  const BUTTON_DOWNS = ["g_21b6d3qcohmu", "g_mq1ob9uc1npn"];
  const CHINOS = "g_vf28ktbdhmtz";
  const NAVY_BLAZER = "g_5josnvyoi4z9";
  const SUEDE_LOAFERS = ["g_8ukg5mi9r3fc", "g_8nrtffa2s13s"];

  it("this rack has one henley look, two oxford looks, two fine knit looks, at most", () => {
    for (const season of SEASONS) {
      for (const occasion of OCCASIONS) {
        const henley = maxDisjoint(cellLooks("7", RACK, occasion.id, season.id));
        assert.ok(henley.length <= 1, `${henley.length} henley looks`);
        for (const look of henley) assert.ok(look.some((g) => g.id === HENLEY));

        const oxford = maxDisjoint(cellLooks("2", RACK, occasion.id, season.id));
        assert.ok(oxford.length <= 2, `${oxford.length} oxford looks`);
        for (const look of oxford) {
          const anchors = [
            look.some((g) => BUTTON_DOWNS.includes(g.id)),
            look.some((g) => g.id === CHINOS),
            look.some((g) => g.id === NAVY_BLAZER),
          ].filter(Boolean).length;
          assert.ok(anchors >= 2, names(look));
        }

        const knit = maxDisjoint(cellLooks("6", RACK, occasion.id, season.id));
        assert.ok(knit.length <= 2, `${knit.length} fine knit looks`);
        for (const look of knit) assert.ok(look.some((g) => SUEDE_LOAFERS.includes(g.id)), names(look));
      }
    }
  });

  it("renders exactly its looks and says how many, never a filler line", async () => {
    const ways = waysAt("weekday", "fall", 73);
    const short = ways.filter((way) => !way.usual && (way.looks.weekday ?? []).length < 3);
    assert.ok(short.length >= 1, "Weekday · Fall has a short way on this rack");
    for (const way of short) {
      const looks = way.looks.weekday ?? [];
      assert.equal(wayChipVisible(way, "weekday"), true);
      assert.equal(renderedSectionLooks([way], "weekday").length, looks.length);
      const html = await renderSections({ ways: [way], occasion: "weekday", season: "fall" });
      assert.equal(html.split('data-collage=""').length - 1, looks.length);
      for (const look of looks) for (const g of look) assert.ok(html.includes(`>${g.name}<`), g.name);
      assert.ok(html.includes(`Only ${looks.length} ${looks.length === 1 ? "look" : "looks"} here.`));
      assert.equal(html.split("looks here.").length + html.split("look here.").length - 2, 1);
      assert.equal(html.includes("None"), false);
      assert.equal(html.includes("Not enough"), false);
    }
  });

  it("a full way has no count line, an empty way has no chip and no section, and a tap hides nothing", async () => {
    const look = (n: number): Garment[] =>
      (["top", "bottom", "footwear"] as const).map((category) =>
        garment({ id: `${category}${n}`, name: `${category} ${n}`, category, subtype: category }),
      );
    const counts = { weekday: 0, out: 0, weekend: 0, travel: 0, comfy: 0 };
    const full: Way = {
      id: "10",
      title: "Clean city sportswear",
      pieces: look(1),
      looks: { weekday: [look(1), look(2), look(3)] },
      counts: { ...counts, weekday: 3 },
    };
    const one: Way = {
      id: "7",
      title: "Henley and relaxed denim",
      pieces: look(4),
      looks: { weekday: [look(4)] },
      counts: { ...counts, weekday: 1 },
    };
    const none: Way = {
      id: "2",
      title: "Oxford, chino, navy blazer",
      pieces: look(5),
      looks: { weekend: [look(5)] },
      counts: { ...counts, weekend: 1 },
    };
    assert.equal(wayChipVisible(none, "weekday"), false);
    assert.equal(renderedSectionLooks([none], "weekday").length, 0);
    const html = await renderSections({ ways: [full, one, none], occasion: "weekday", season: "fall" });
    const titles = [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((hit) => hit[1]);
    assert.deepEqual(titles, ["Top 1, top 2, top 3", "Top 4"]);
    assert.equal(html.includes("in your closet."), false);
    assert.ok(html.includes("Only 1 look here."));
    const tapped = await renderSections({
      ways: [full, one, none],
      occasion: "weekday",
      season: "fall",
      activeId: "7",
    });
    const tappedTitles = [...tapped.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((hit) => hit[1]);
    assert.deepEqual(tappedTitles, ["Top 4", "Top 1, top 2, top 3"]);
    assert.equal(tapped.includes("Not enough"), false);
    assert.equal(tapped.includes("Weekend"), false);
    assert.deepEqual(
      renderedSectionLooks([full, one, none], "weekday", "7").map((row) => row.garmentIds[0]),
      ["top4", "top1", "top2", "top3"],
    );
  });
});

describe("the loose phrases stay out of henley and oxford", () => {
  type CellRow = { key: string; required: string[]; slots: Record<string, { core: string[]; compatible: string[] }> };
  const cell = (cellKey: string): CellRow => {
    const row = (library.cells as CellRow[]).find((c) => c.key === cellKey);
    assert.ok(row, cellKey);
    return row;
  };

  it("zip knit is not a henley, and a cable knit is not an oxford", () => {
    const henley = cell("henley_denim");
    assert.deepEqual(henley.slots.top!.core, ["henley"]);
    assert.equal(henley.slots.top!.core.includes("zip knit"), false);
    assert.equal(henley.slots.bottom!.compatible.includes("relaxed or dark trouser"), false);
    assert.deepEqual([...henley.required].sort(), ["bottom", "top"]);
    const ivy = cell("ivy_prep");
    assert.equal(ivy.slots.top!.core.includes("cable"), false);
    assert.equal(cell("country_stable").slots.top!.core.includes("cable"), true);
    assert.equal(cell("fine_knit_loafer").slots.top!.core.includes("linen shirt"), false);
    assert.deepEqual(cell("fine_knit_loafer").slots.shoe!.core, ["suede loafer"]);
  });

  it("the half-zip look is not Henley, and the cable-knit look is not Oxford", () => {
    const halfZip = pick("g_rpjfgscii90r", "g_yfkavdj5irwe", "g_5g4fqg77s4rw");
    const cable = pick("g_salzdhuswyd3", "g_x1vivoqz2ixd", "g_2djvq6l9qxbb");
    assert.match(names(halfZip), /half-zip/i);
    assert.match(names(cable), /cable/i);
    for (const season of SEASONS) {
      for (const occasion of OCCASIONS) {
        const ctx = { occasion: occasion.id, season: season.id, pool: RACK };
        assert.notEqual(sharedDetector(halfZip, ctx, RACK)?.title, "Henley and relaxed denim");
        assert.notEqual(detectorTitle(halfZip, ctx), "Henley and relaxed denim");
        assert.notEqual(sharedDetector(cable, ctx, RACK)?.title, "Oxford, chino, navy blazer");
        assert.notEqual(detectorTitle(cable, ctx), "Oxford, chino, navy blazer");
      }
    }
  });

  it("a navy blazer finishes an oxford look, and a chino alone does not start one", () => {
    const [polo, chinos, loafers, blazer] = pick(
      "g_bq9qnaa1vkon",
      "g_vf28ktbdhmtz",
      "g_8nrtffa2s13s",
      "g_5josnvyoi4z9",
    ) as [Garment, Garment, Garment, Garment];
    /* Fall: the wool blazer is a summer-cloth fail (XC-SEA-1) now that every rule is pass or fail. */
    const ctx = { occasion: "out", season: "fall", pool: RACK };
    assert.notEqual(sharedDetector([polo, chinos, loafers], ctx, RACK)?.title, "Oxford, chino, navy blazer");
    assert.equal(sharedDetector([polo, chinos, loafers, blazer], ctx, RACK)?.title, "Oxford, chino, navy blazer");
    assert.equal(sharedDetector([polo, chinos, loafers, blazer], { ...ctx, season: "summer" }, RACK), null);
  });
});

describe("a tapped way leads This week", () => {
  const ways = waysAt("weekday", "fall", 73).filter((way) => !way.usual);
  const way = ways[0]!;
  const mine = way.looks.weekday ?? [];
  const others = ways.slice(1).flatMap((other) => other.looks.weekday ?? []);
  const asLook = (pieces: Garment[], n: number): Look => ({
    id: `row${n}`,
    name: names(pieces),
    occasion: "weekday",
    garmentIds: pieces.map((g) => g.id),
    source: "ai",
    lookbook: true,
    createdAt: "2026-10-06T00:00:00.000Z",
  });
  const mineKeys = new Set(mine.map((look) => key(look.map((g) => g.id))));
  const row = others
    .filter((look) => !mineKeys.has(key(look.map((g) => g.id))))
    .slice(0, 3)
    .map(asLook);

  it("puts the way's true looks first and keeps the rest of the row", () => {
    assert.ok(mine.length >= 1);
    assert.equal(row.length, 3);
    const out = wayFirstRow(row, way, "weekday");
    const firstIds = mine[0]!.map((g) => g.id);
    assert.deepEqual(out[0]!.garmentIds, firstIds);
    assert.equal(out[0]!.id, `way:${way.id}:weekday:0:${firstIds.join(".")}`);
    assert.equal(out[0]!.source, "ai");
    assert.equal(out[0]!.lookbook, false);
    assert.equal(out[0]!.occasion, "weekday");
    assert.deepEqual(
      out.slice(0, mine.length).map((look) => look.garmentIds),
      mine.map((look) => look.map((g) => g.id)),
    );
    assert.deepEqual(out.slice(mine.length), row);
    assert.notDeepEqual(
      out.map((look) => look.id),
      row.map((look) => look.id),
    );
    for (const look of out.slice(0, mine.length)) assert.equal(misfile(way.id, pick(...look.garmentIds)), null);
    const keys = out.map((look) => key(look.garmentIds));
    assert.equal(new Set(keys).size, keys.length);
  });

  it("shows one card per combination, eight at most, and leaves the row alone with no way", () => {
    const again: Look = { ...asLook([...mine[0]!].reverse(), 90), id: "same-clothes" };
    const out = wayFirstRow([again, ...row], way, "weekday");
    assert.equal(out.some((look) => look.id === "same-clothes"), false);
    assert.equal(out.length, mine.length + row.length);
    const long = Array.from({ length: 10 }, (_, n) =>
      asLook(
        (["top", "bottom", "footwear"] as const).map((category) =>
          garment({ id: `${category}${n}`, name: `${category} ${n}`, category, subtype: category }),
        ),
        n,
      ),
    );
    const capped = wayFirstRow(long, way, "weekday");
    assert.equal(capped.length, 8);
    assert.deepEqual(capped.slice(mine.length), long.slice(0, 8 - mine.length));
    assert.equal(wayFirstRow(row, undefined, "weekday"), row);
    assert.deepEqual(wayFirstRow(row, way, "out").slice(-row.length), row);
  });
});

describe("the card tag says each thing once", () => {
  const words = (line: string) => line.toLowerCase().match(/[a-z]+/g) ?? [];

  it("joins the way, the occasion, and the season", () => {
    assert.equal(cardTag(null, "Weekday", "Fall"), "Weekday · Fall");
    assert.equal(
      cardTag("Henley and relaxed denim", "Weekday", "Fall"),
      "Henley and relaxed denim · Weekday · Fall",
    );
    assert.equal(cardTag("", "Weekday", "Fall"), "Weekday · Fall");
    for (const line of [cardTag(null, "Weekday", "Fall"), cardTag("Henley and relaxed denim", "Weekday", "Fall")]) {
      assert.equal(new Set(words(line)).size, words(line).length, line);
    }
  });

  it("the lookbook card renders the tag, with the label and not the id", () => {
    const book = readFileSync(new URL("../../routes/lookbook.tsx", import.meta.url), "utf8");
    assert.match(book, /\{cardTag\(wayTitle, occasionLabel, seasonLabel\)\}/);
    assert.equal(book.includes("?? chapterLabel"), false);
    assert.match(book, /occasionLabel=\{chapterLabel\}/);
    // The sections render the rows as built by rowWays (up to ROW_MAX), not the engine's five.
    assert.match(book, /ways=\{shownWays\}/);
  });
});

describe("look-alike merge", () => {
  const closet = JSON.parse(
    readFileSync(new URL("../__fixtures__/lookbook-closet-2026-11-14.json", import.meta.url), "utf8"),
  ) as Garment[];
  const twins = twinGroups(closet);
  const byId = new Map(closet.map((g) => [g.id, g]));
  const key = (id: string) => twins.key(byId.get(id)!);

  it("joins a blank to the one filled piece with the same name and subtype", () => {
    assert.equal(key("g_6xkkzn06sbdm"), key("g_gyc76ur3ikb9"));
    assert.equal(key("g_k75fdfdsnak0"), key("g_yfkavdj5irwe"));
  });

  it("does not merge different names that share a colour and a last noun", () => {
    const navy = ["g_v3ovns4bv344", "g_dscxzk8inlx2", "g_dzsh3qh7v6sb", "g_twp15jpdf6h3"];
    assert.equal(new Set(navy.map(key)).size, navy.length);
    assert.notEqual(key("g_7z48xpoqh5tx"), key("g_teatot7o1lst"));
    assert.notEqual(key("g_nk43jo5cbvn1"), key("g_szj91ziihfpw"));
    assert.notEqual(key("g_bee1dg9rnfe5"), key("g_yfkavdj5irwe"));
    assert.notEqual(key("g_bee1dg9rnfe5"), key("g_k75fdfdsnak0"));
  });

  it("keeps two shirts under one name apart when the subtype differs", () => {
    assert.notEqual(key("g_21b6d3qcohmu"), key("g_z6syv3lx30tn"));
  });
});
