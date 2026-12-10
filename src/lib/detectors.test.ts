import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  cellGateOpen,
  cellLooks,
  detectorTitle,
  detectorTitles,
  maxDisjoint,
  renderedSectionLooks,
  titlesAreClothes,
  visibleDetectors,
  wayChipVisible,
  type Way,
} from "./detectors.ts";
import type { Garment } from "./types.ts";

const BANNED =
  /\b(Polo|Purple|RRL|ALD|Faloni|545|Sweet Stable|Italian summer|Italian winter)\b/;

function g(
  partial: Pick<Garment, "id" | "name" | "category" | "subtype"> & Partial<Garment>,
): Garment {
  return {
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
    seasons: ["fall"],
    imageSrc: "/x.jpg",
    cutoutSrc: "/x.jpg",
    imageSource: "official",
    matteQuality: "clean",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-01-01T12:00:00.000Z",
    ...partial,
  };
}

async function renderSections(
  garments: Garment[],
  props: Record<string, unknown> = {},
): Promise<string> {
  const ts = await import("typescript");
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const src = readFileSync(
    new URL("../components/closet/detector-sections.tsx", import.meta.url),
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
  const detectorsHref = new URL("./detectors.ts", import.meta.url).href;
  const jsxHref = import.meta.resolve("react/jsx-runtime");
  const collageHref = new URL("./look-collage.ts", import.meta.url).href;
  const dir = mkdtempSync(join(tmpdir(), "detectors-"));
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
    return renderToStaticMarkup(createElement(mod.DetectorSections, { garments, ...props }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function titlesOf(html: string): string[] {
  return [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((hit) => hit[1] ?? "");
}

function many(prefix: string, name: string, category: Garment["category"], subtype: string, extra: Partial<Garment> = {}): Garment[] {
  return [0, 1, 2].map((i) =>
    g({ id: `${prefix}${i}`, name: `${name} ${i + 1}`, category, subtype, ...extra }),
  );
}

describe("detectors", () => {
  it("three graphic looks clear 13, and one keyword trio does not", async () => {
    const rack = [
      ...many("tee", "graphic tee", "top", "tee", { colors: ["navy"], material: "cotton" }),
      ...many("jean", "indigo jean", "bottom", "jean", { colors: ["navy"], material: "denim" }),
      ...many("shoe", "retro sneaker", "footwear", "sneaker", { colors: ["white"], material: "leather" }),
      g({ id: "fl", name: "grey flannel trouser", category: "bottom", subtype: "trouser", material: "flannel", colors: ["grey"] }),
    ];
    const ways = visibleDetectors(rack, { season: "fall" });
    assert.equal(ways.some((way) => way.usual), false);
    assert.ok(ways.some((way) => way.id === "13"));
    assert.equal(ways.some((way) => way.id === "9"), false);
    assert.equal(ways.some((way) => way.id === "8"), false);
    assert.ok(ways.length <= 4);
    const shown = ways.find((way) => way.id === "13")!;
    for (const looks of Object.values(shown.looks)) {
      if (!looks || looks.length < 3) continue;
      const used = new Set<string>();
      for (const look of looks) {
        assert.equal(look.length >= 3 && look.length <= 4, true);
        for (const piece of look) {
          assert.equal(used.has(piece.id), false);
          used.add(piece.id);
        }
      }
    }
    const html = await renderSections(rack, { season: "fall", occasion: "weekend" });
    const titles = titlesOf(html);
    assert.ok(titles.includes("Graphic tee and retro sneaker"));
    assert.match(html, /data-collage/);
    assert.match(html, /graphic tee 1/);
    // CD's caption: the piece names on one line, in collage order (top, bottom, shoes).
    assert.match(html, /<p class="mt-1 text-xs[^"]*">graphic tee 1 · indigo jean \d · retro sneaker \d<\/p>/);
    assert.equal(titles.includes("Flannel, cashmere, dark suede"), false);
    assert.equal(titles.includes("Linen and a soft jacket"), false);
    assert.equal(html.includes("None"), false);
    for (const title of titles) assert.equal(BANNED.test(title), false);
  });

  it("one linen look is not a finished cell, and a tiny closet still says Your usual", async () => {
    const rack = [
      g({ id: "shirt", name: "linen camp collar", category: "top", subtype: "camp shirt", material: "linen" }),
      g({ id: "bottom", name: "linen gurkha", category: "bottom", subtype: "gurkha", material: "linen" }),
      g({ id: "shoe", name: "suede loafer", category: "footwear", subtype: "loafer", material: "suede" }),
    ];
    const ways = visibleDetectors(rack, { season: "fall" });
    assert.equal(ways.some((way) => way.id === "5"), false);
    assert.equal(ways.some((way) => way.usual), true);
    assert.equal(ways.some((way) => way.title === "Linen and a soft jacket" && !way.usual), false);
    const html = await renderSections(rack, { season: "fall" });
    const titles = titlesOf(html);
    assert.equal(titles.includes("Shrunken grey suit"), false);
    assert.equal(titles.includes("Your usual"), false);
    assert.match(html, /data-usual-reason/);
    assert.match(html, /jacket|top, a bottom, and a shoe/);
    assert.equal(html.includes("None"), false);
    const empty = visibleDetectors([], { season: "fall" });
    assert.equal(empty[0]?.title, "Your usual");
    assert.equal(empty[0]?.usual, true);
    const winter = visibleDetectors(rack, { season: "winter" });
    assert.equal(winter.some((way) => way.title === "Linen and a soft jacket" && !way.usual), false);
  });

  it("ranks by dressed cells, not by list order, and stops at four", () => {
    const rack = [
      ...many("tee", "graphic tee", "top", "tee", { colors: ["navy"], material: "cotton" }),
      ...many("jean", "indigo jean", "bottom", "jean", { colors: ["navy"], material: "denim" }),
      ...many("shoe", "retro sneaker", "footwear", "sneaker", { colors: ["white"], material: "leather" }),
      g({ id: "w", name: "western snap shirt", category: "top", subtype: "shirt", colors: ["indigo"], material: "denim" }),
      g({ id: "d", name: "raw denim", category: "bottom", subtype: "denim", colors: ["indigo"], material: "denim" }),
      g({ id: "r", name: "roper boot", category: "footwear", subtype: "boot", colors: ["brown"], material: "leather" }),
    ];
    const ways = visibleDetectors(rack, { season: "fall" });
    assert.ok(ways.length <= 4);
    assert.equal(ways[0]?.id, "13");
    assert.equal(ways.some((way) => way.id === "1"), false);
    assert.notDeepEqual(ways.map((way) => way.id), ["1", "2", "3", "4"]);
  });

  it("keeps the shipped gates, and a colour chip that clears nothing falls through", async () => {
    assert.equal(cellGateOpen("country_stable", "out", "fall"), false);
    assert.equal(cellGateOpen("country_stable", "weekday", "fall"), true);
    assert.equal(cellGateOpen("linen_soft", "comfy", "fall"), false);
    assert.equal(cellGateOpen("linen_soft", "weekend", "winter"), false);
    assert.equal(cellGateOpen("flannel_cashmere", "comfy", "fall"), false);
    assert.equal(cellGateOpen("flannel_cashmere", "weekend", "summer"), false);
    assert.equal(cellGateOpen("graphic_street", "weekday", "fall"), false);
    assert.equal(cellGateOpen("soft_outdoor", "travel", "fall"), false);
    assert.equal(cellGateOpen("soft_outdoor", "weekend", "summer"), false);
    assert.equal(cellGateOpen("glossy_formal", "comfy", "fall"), false);
    assert.equal(cellGateOpen("shrunken_suit", "weekend", "summer"), false);
    assert.equal(cellGateOpen("print_plain", "comfy", "fall"), false);
    assert.equal(cellGateOpen("worn_paris", "weekday", "fall"), false);
    const rack = [
      ...many("tee", "graphic tee", "top", "tee", { colors: ["navy"], material: "cotton" }),
      ...many("jean", "indigo jean", "bottom", "jean", { colors: ["navy"], material: "denim" }),
      ...many("shoe", "retro sneaker", "footwear", "sneaker", { colors: ["white"], material: "leather" }),
    ];
    const plain = visibleDetectors(rack, { season: "fall" });
    assert.equal(plain.some((way) => way.id === "13"), true);
    const chip = visibleDetectors(rack, { season: "fall", color: "pink" });
    assert.equal(chip.some((way) => way.usual), true);
    assert.equal(chip.some((way) => way.id === "13" && !way.usual), false);
    const html = await renderSections(rack, { season: "fall", color: "pink" });
    assert.equal(titlesOf(html).includes("Your usual"), false);
    assert.match(html, /data-usual-reason/);
    const dead = g({
      id: "g_37e5eqjwgd3d",
      name: "white retro sneaker",
      category: "footwear",
      subtype: "sneaker",
      colors: ["white"],
      material: "leather",
    });
    const poisoned = [
      ...many("tee2", "graphic tee", "top", "tee", { colors: ["navy"], material: "cotton" }),
      ...many("jean2", "indigo jean", "bottom", "jean", { colors: ["navy"], material: "denim" }),
      ...many("ok", "retro sneaker", "footwear", "sneaker", { colors: ["white"], material: "leather" }),
      dead,
      g({ id: "g_c6qdv5c3gkor", name: "grey retro sneaker", category: "footwear", subtype: "sneaker", colors: ["grey"], material: "leather" }),
      g({ id: "g_x0ro1mg2gu0a", name: "black retro sneaker", category: "footwear", subtype: "sneaker", colors: ["black"], material: "leather" }),
    ];
    const looks = cellLooks("13", poisoned, "weekend", "fall");
    assert.ok(looks.length >= 3);
    assert.equal(looks.some((look) => look.some((piece) => piece.id.startsWith("g_"))), false);
  });

  it("shows a short chapter as it is, and a way with no look here is absent", async () => {
    const look = (n: number): Garment[] => [
      g({ id: `t${n}`, name: `graphic tee ${n}`, category: "top", subtype: "tee" }),
      g({ id: `b${n}`, name: `indigo jean ${n}`, category: "bottom", subtype: "jean" }),
      g({ id: `s${n}`, name: `retro sneaker ${n}`, category: "footwear", subtype: "sneaker" }),
    ];
    const counts = { weekday: 1, out: 0, weekend: 4, travel: 0, comfy: 4 };
    const way: Way = {
      id: "13",
      title: "Graphic tee and retro sneaker",
      pieces: look(0),
      looks: { weekday: [look(0)], weekend: [look(1), look(2), look(3), look(4)], comfy: [look(5), look(6), look(7)] },
      counts,
    };
    const hidden = await renderSections([], { ways: [way], occasion: "out", season: "fall" });
    assert.equal(hidden.includes("Graphic tee and retro sneaker"), false);
    assert.equal(hidden.includes("None"), false);
    const short = await renderSections([], {
      ways: [way],
      occasion: "weekday",
      season: "fall",
      activeId: "13",
    });
    assert.match(short, /graphic tee 0/);
    assert.match(short, /Only 1 look here\./);
    assert.equal(short.includes("Not enough"), false);
    assert.equal(short.includes("Weekend"), false);
    assert.equal(short.includes("None"), false);
    const disjoint = maxDisjoint([
      [g({ id: "a", name: "a", category: "top", subtype: "tee" }), g({ id: "b", name: "b", category: "bottom", subtype: "jean" })],
      [g({ id: "a", name: "a", category: "top", subtype: "tee" }), g({ id: "c", name: "c", category: "bottom", subtype: "jean" })],
      [g({ id: "d", name: "d", category: "top", subtype: "tee" }), g({ id: "e", name: "e", category: "bottom", subtype: "jean" })],
    ]);
    assert.equal(disjoint.length, 2);
  });

  it("October weekday fall hides a shoeless way and a linen cell under three", async () => {
    const noShoe = [
      ...many("tee", "graphic tee", "top", "tee", { colors: ["navy"], material: "cotton" }),
      ...many("jean", "indigo jean", "bottom", "jean", { colors: ["navy"], material: "denim" }),
      ...many("lf", "brown loafers", "footwear", "loafer", { colors: ["brown"], material: "leather" }),
    ];
    const graphic = visibleDetectors(noShoe, { occasion: "weekend", season: "fall", weatherF: 73 });
    assert.equal(graphic.some((way) => way.id === "13"), false);
    const linen = [
      g({ id: "shirt", name: "linen camp collar", category: "top", subtype: "camp shirt", material: "linen" }),
      g({ id: "bottom", name: "linen gurkha", category: "bottom", subtype: "gurkha", material: "linen" }),
      g({ id: "shoe", name: "suede loafer", category: "footwear", subtype: "loafer", material: "suede" }),
    ];
    const soft = visibleDetectors(linen, { occasion: "weekend", season: "fall", weatherF: 73 });
    assert.equal(soft.some((way) => way.title === "Linen and a soft jacket" && !way.usual), false);
    const weekday = visibleDetectors(linen, { occasion: "weekday", season: "fall" });
    assert.equal(weekday.some((way) => way.title === "Linen and a soft jacket" && !way.usual), false);
    assert.equal(wayChipVisible(weekday[0]!, "weekday"), false);
    assert.equal(
      detectorTitle(linen, { occasion: "weekday", season: "fall", pool: linen }),
      null,
    );
    assert.equal(renderedSectionLooks(weekday, "weekday").length, 0);
    const html = await renderSections(linen, { occasion: "weekday", season: "fall" });
    assert.equal(html.includes("Linen and a soft jacket"), false);
  });

  it("a rendered section look is on screen, and a hidden look is not", () => {
    const one = [
      g({ id: "t", name: "linen camp", category: "top", subtype: "camp" }),
      g({ id: "b", name: "linen trouser", category: "bottom", subtype: "trouser" }),
      g({ id: "s", name: "suede loafer", category: "footwear", subtype: "loafer" }),
    ];
    const weekend = [1, 2, 3].map((n) => [
      g({ id: `t${n}`, name: `graphic tee ${n}`, category: "top", subtype: "tee" }),
      g({ id: `b${n}`, name: `jean ${n}`, category: "bottom", subtype: "jean" }),
      g({ id: `s${n}`, name: `sneaker ${n}`, category: "footwear", subtype: "sneaker" }),
    ]);
    const counts = { weekday: 1, out: 0, weekend: 3, travel: 0, comfy: 0 };
    const way: Way = {
      id: "8",
      title: "Linen and a soft jacket",
      pieces: one,
      looks: { weekday: [one], weekend },
      counts,
    };
    assert.equal(wayChipVisible(way, "weekday"), true);
    assert.deepEqual(
      renderedSectionLooks([way], "weekday").map((look) => look.garmentIds),
      [["t", "b", "s"]],
    );
    assert.equal(wayChipVisible(way, "out"), false);
    assert.equal(renderedSectionLooks([way], "out").length, 0);
    const shown = renderedSectionLooks([way], "weekend");
    assert.equal(shown.length, 3);
    assert.equal(shown.some((look) => look.garmentIds.includes("t")), false);
    assert.equal(wayChipVisible(way, "weekend"), true);
    const outOnly = [g({ id: "o", name: "out tee", category: "top", subtype: "tee" })];
    const full: Way = {
      id: "13",
      title: "Graphic tee and retro sneaker",
      pieces: weekend[0]!,
      looks: { weekday: weekend, out: [outOnly] },
      counts: { weekday: 3, out: 1, weekend: 0, travel: 0, comfy: 0 },
    };
    const onPage = renderedSectionLooks([full], "weekday");
    assert.equal(onPage.length, 3);
    assert.equal(onPage.some((look) => look.garmentIds.includes("o")), false);
    assert.equal(wayChipVisible(full, "out"), false);
    assert.equal(renderedSectionLooks([full], "out").length, 0);
  });

  it("a finished look renders plates, and an empty usual has no heading", async () => {
    const look = [
      g({ id: "t", name: "Navy oxford", category: "top", subtype: "oxford" }),
      g({ id: "b", name: "Tan chinos", category: "bottom", subtype: "chino" }),
      g({ id: "s", name: "Brown loafers", category: "footwear", subtype: "loafer" }),
    ];
    const way: Way = {
      id: "2",
      title: "Oxford and chinos",
      pieces: look,
      looks: { weekday: [look, look, look] },
      counts: { weekday: 3, out: 0, weekend: 0, travel: 0, comfy: 0 },
    };
    const html = await renderSections([], { ways: [way], occasion: "weekday", season: "fall" });
    assert.match(html, /<h2[^>]*>Oxford and chinos<\/h2>/);
    assert.match(html, /data-collage/);
    assert.match(html, /Navy oxford/);
    assert.match(html, /Tan chinos/);
    assert.match(html, /Brown loafers/);
    // CD's caption line under the collage: the names joined with a middle dot, in collage order.
    assert.equal(html.split("Navy oxford · Tan chinos · Brown loafers").length - 1, 3);
    const empty = await renderSections([], {
      ways: [
        {
          id: "usual",
          title: "Your usual",
          pieces: [],
          looks: {},
          counts: { weekday: 0, out: 0, weekend: 0, travel: 0, comfy: 0 },
          usual: true,
          reason: "Weekday · Fall needs a top, a bottom, and a shoe from this closet.",
        },
      ],
      occasion: "weekday",
    });
    assert.equal(titlesOf(empty).includes("Your usual"), false);
    assert.match(empty, /data-usual-reason/);
    assert.match(empty, /top, a bottom, and a shoe/);
  });

  it("a plate is the collage with its caption under it in flow, and the short note sits after the row", async () => {
    const look = (n: number): Garment[] => [
      g({ id: `t${n}`, name: `Navy oxford ${n}`, category: "top", subtype: "oxford" }),
      g({ id: `b${n}`, name: `Tan chinos ${n}`, category: "bottom", subtype: "chino" }),
      g({ id: `s${n}`, name: `Brown loafers ${n}`, category: "footwear", subtype: "loafer" }),
    ];
    const way: Way = {
      id: "2",
      title: "Oxford and chinos",
      pieces: look(1),
      looks: { weekday: [look(1), look(2)] },
      counts: { weekday: 2, out: 0, weekend: 0, travel: 0, comfy: 0 },
    };
    const html = await renderSections([], { ways: [way], occasion: "weekday", season: "fall" });
    // Heading, then the chapter label, then the row: in-flow siblings inside one section.
    assert.match(html, /<section><h2[^>]*>Oxford and chinos<\/h2><div><p[^>]*>Weekday<\/p><div data-plate-rack="Oxford and chinos outfits">/);
    // The collage is the card's art (its own 1:1.28 box, nothing clipped), and CD's caption
    // follows it in flow inside the one button: a serif title, then the one-line piece list.
    const cards = html.split('<div class="w-full" data-detector-card="true">').slice(1);
    assert.equal(cards.length, 2);
    for (const card of cards) {
      assert.match(card, /^<button type="button"[^>]*><div data-collage="">/);
      assert.match(
        card,
        /<\/div><p class="mt-3 font-editorial[^"]*">[^<]+<\/p><p class="mt-1 text-xs[^"]*text-ink-soft[^"]*">[^<]+ · [^<]+ · [^<]+<\/p><\/button><\/div>/,
      );
      assert.equal(card.includes("<ul"), false);
    }
    // The title is the garment names of the pieces in the look.
    assert.match(html, /<p class="mt-3 font-editorial[^"]*">Navy oxford 1, Tan chinos 1, Brown loafers 1<\/p>/);
    assert.match(html, /<p class="mt-3 font-editorial[^"]*">Navy oxford 2, Tan chinos 2, Brown loafers 2<\/p>/);
    // The short note closes the row and the last card first; it is never inside a card.
    assert.match(
      html,
      /<\/button><\/div><\/div><p data-way-short="true" class="[^"]*">Only 2 looks here\.<\/p><\/div><\/section>/,
    );
    assert.equal(html.split("data-way-short").length - 1, 1);
    const source = readFileSync(
      new URL("../components/closet/detector-sections.tsx", import.meta.url),
      "utf8",
    );
    const plateCard = source.slice(source.indexOf("function PlateCard"), source.indexOf("function Chapter"));
    assert.match(
      plateCard,
      /<button[\s\S]*?<LookCollage pieces=\{look\} \/>\s*<p className="[^"]*font-editorial[^"]*">\{ideaTitle\(look\)\}<\/p>\s*<p className="[^"]*text-ink-soft[^"]*">\{pieceLine\(look\)\}<\/p>\s*<\/button>/,
    );
    // Passive collage: no onPick, so clicks bubble to the button; the old 2:3 clip box is gone.
    assert.equal(/<LookCollage[^>]*onPick/.test(plateCard), false);
    assert.equal(plateCard.includes("aspect-[2/3]"), false);
    assert.equal(plateCard.includes("overflow-hidden"), false);
    assert.equal(plateCard.includes("<FlatLay"), false);
    assert.equal(plateCard.includes("<LookKit"), false);
    assert.equal(plateCard.includes("<ul"), false);
  });

  it("every plate is one button that opens its exact pieces", async () => {
    const look = (n: number): Garment[] => [
      g({ id: `t${n}`, name: `Navy oxford ${n}`, category: "top", subtype: "oxford" }),
      g({ id: `b${n}`, name: `Tan chinos ${n}`, category: "bottom", subtype: "chino" }),
      g({ id: `s${n}`, name: `Brown loafers ${n}`, category: "footwear", subtype: "loafer" }),
    ];
    const titled: Way = {
      id: "2",
      title: "Oxford and chinos",
      pieces: look(1),
      looks: { weekday: [look(1), look(2)] },
      counts: { weekday: 2, out: 0, weekend: 0, travel: 0, comfy: 0 },
    };
    const html = await renderSections([], { ways: [titled], occasion: "weekday", season: "fall" });
    assert.equal(html.split('<button type="button"').length - 1, 2);
    for (const n of [1, 2]) {
      assert.equal(
        html.split(`aria-label="Open Navy oxford ${n}, Tan chinos ${n}, Brown loafers ${n}"`).length - 1,
        1,
      );
    }
    const usual: Way = {
      id: "usual",
      title: "Your usual",
      pieces: [],
      looks: { weekday: [look(1), look(2)], weekend: [look(3), look(4)] },
      counts: { weekday: 2, out: 0, weekend: 2, travel: 0, comfy: 0 },
      usual: true,
    };
    const usualHtml = await renderSections([], { ways: [usual], occasion: "weekday", season: "fall" });
    const plates = usualHtml.split('<div class="w-full" data-detector-card="true">').length - 1;
    assert.equal(plates, 4);
    assert.equal(usualHtml.split('<button type="button"').length - 1, plates);
    const source = readFileSync(
      new URL("../components/closet/detector-sections.tsx", import.meta.url),
      "utf8",
    );
    const plateCard = source.slice(source.indexOf("function PlateCard"), source.indexOf("function Chapter"));
    for (const bit of ["<button", 'type="button"', "onOpen", "aria-label"]) {
      assert.equal(plateCard.includes(bit), true, bit);
    }
    const imports = source.split("\n").filter((line) => line.startsWith("import "));
    assert.deepEqual(imports, [
      'import { LookCollage } from "@/components/closet/look-collage";',
      'import { sectionRows, visibleDetectors, type Way } from "@/lib/detectors";',
      'import { ideaTitle, looksHereLine, pieceLine, shownRowTitle } from "@/lib/look-collage";',
      'import type { Garment, Occasion, Season } from "@/lib/types";',
      'import { PlateRack } from "@/components/closet/plate-rack";',
    ]);
  });

  it("each way is one labelled rack of full-width plates, and Your usual is one too", async () => {
    const look = (n: number): Garment[] => [
      g({ id: `t${n}`, name: `Navy oxford ${n}`, category: "top", subtype: "oxford" }),
      g({ id: `b${n}`, name: `Tan chinos ${n}`, category: "bottom", subtype: "chino" }),
      g({ id: `s${n}`, name: `Brown loafers ${n}`, category: "footwear", subtype: "loafer" }),
    ];
    const card = /^<button type="button"[^>]*><div data-collage="">/;
    const titled: Way = {
      id: "2",
      title: "Oxford and chinos",
      pieces: look(1),
      looks: { weekday: [look(1), look(2), look(3)] },
      counts: { weekday: 3, out: 0, weekend: 0, travel: 0, comfy: 0 },
    };
    const html = await renderSections([], { ways: [titled], occasion: "weekday", season: "fall" });
    assert.equal(html.split("data-plate-rack=").length - 1, 1);
    assert.equal(html.split('<div data-plate-rack="Oxford and chinos outfits">').length - 1, 1);
    const cards = html.split('<div class="w-full" data-detector-card="true">').slice(1);
    assert.equal(cards.length, 3);
    for (const [i, piece] of cards.entries()) {
      assert.match(piece, card);
      assert.equal(piece.split('<button type="button"').length - 1, 1);
      assert.equal(piece.split('data-collage=""').length - 1, 1);
      assert.equal(
        piece.split(`aria-label="Open Navy oxford ${i + 1}, Tan chinos ${i + 1}, Brown loafers ${i + 1}"`).length - 1,
        1,
      );
    }
    assert.equal(html.includes("look-swipe"), false);
    const usual: Way = {
      id: "usual",
      title: "Your usual",
      pieces: [],
      looks: { weekday: [look(1), look(2)], weekend: [look(3), look(4)] },
      counts: { weekday: 2, out: 0, weekend: 2, travel: 0, comfy: 0 },
      usual: true,
    };
    const usualHtml = await renderSections([], { ways: [usual], occasion: "weekday", season: "fall" });
    assert.equal(usualHtml.split("data-plate-rack=").length - 1, 1);
    assert.equal(usualHtml.split('<div data-plate-rack="Your usual outfits">').length - 1, 1);
    const usualCards = usualHtml.split('<div class="w-full" data-detector-card="true">').slice(1);
    assert.equal(usualCards.length, 4);
    for (const [i, piece] of usualCards.entries()) {
      assert.match(piece, card);
      assert.equal(piece.split('<button type="button"').length - 1, 1);
      assert.equal(piece.split('data-collage=""').length - 1, 1);
      assert.equal(
        piece.split(`aria-label="Open Navy oxford ${i + 1}, Tan chinos ${i + 1}, Brown loafers ${i + 1}"`).length - 1,
        1,
      );
    }
    assert.equal(usualHtml.includes("look-swipe"), false);
  });

  it("section titles are clothes, at most four, and Joe's labels are not headings", () => {
    assert.equal(titlesAreClothes(), true);
    assert.ok(detectorTitles().length <= 15);
    for (const title of detectorTitles()) assert.equal(BANNED.test(title), false);
    const sections = readFileSync(
      new URL("../components/closet/detector-sections.tsx", import.meta.url),
      "utf8",
    );
    const book = readFileSync(new URL("../routes/lookbook.tsx", import.meta.url), "utf8");
    assert.match(sections, /shownRowTitle\(row\.title, looks\)/);
    assert.match(sections, /<h2[^>]*>\{heading\}<\/h2>/);
    assert.equal(BANNED.test(sections), false);
    // Joe removed the Houses and ways chip rows; the app is for everyone.
    assert.equal(book.includes("data-house-row"), false);
    assert.equal(BANNED.test(book), false);
  });
});
