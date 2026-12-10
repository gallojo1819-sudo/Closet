/* Book supply study. node --experimental-strip-types src/lib/__fixtures__/supply-study.ts <f> <highF>
   Read-only. CLOSET defaults to the live dump outside the repo. --supply adds the exhaustive count. */
import { register } from "node:module";
import { readFileSync } from "node:fs";
import { mock } from "node:test";

register(new URL("../../../scripts/ts-ext.mjs", import.meta.url), { parentURL: import.meta.url });
mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-10T17:30:00.000Z") });

const det = await import("../detectors.ts");
const lb = await import("../lookbook.ts");
const { advanceRotation, emptyRotation } = await import("../rotation.ts");
const { weekLeadPiece } = await import("../look.ts");
const { emptyTaste } = await import("../taste.ts");
const { livePool } = await import("../rack.ts");
const { sittingPieceId } = await import("../gaps.ts");
const { sneakerPiece } = await import("../outfit-rules.ts");
const { leadPiece } = await import("../look-collage.ts");
const { pickDropIds } = await import("../drop-pick.ts");
const sf = await import("../style-family.ts");
const style = await import("../style.ts");
const legal = await import("../stylist/legal.ts");
const { seasonFromWeather } = await import("../season.ts");
const { bookSupply } = await import("../lookbook-supply.ts");
const { dressOuterTempF } = await import("../style-family.ts");

const FILE = process.env.CLOSET ?? new URL("./live-closet-rev158.json", import.meta.url);
const garments = livePool(JSON.parse(readFileSync(FILE, "utf8")));
const f = Number(process.argv[2] ?? 50);
const highF = Number(process.argv[3] ?? f);
const fams = (process.argv.find((arg) => arg.includes(",")) ?? "streetwear,preppy,modern,workwear,tailored").split(",");
const withSupply = process.argv.includes("--supply");
const season = seasonFromWeather(f, new Date("2026-12-10T17:30:00.000Z"));
const weather = { f, highF, label: "x", code: 0, measured: true as const, wet: false, windy: false };
const temp = dressOuterTempF(weather);
const conditions = { highF, wet: false, windy: false };
const taste = emptyTaste();
const byId = new Map(garments.map((g) => [g.id, g]));
const twins = det.twinGroups(garments);
const tk = (g: { id: string }) => twins.key(g as never);
const nm = (ids: string[]) => ids.map((id) => byId.get(id)?.name ?? id).join(" | ");
const out: Record<string, unknown> = { f, highF, temp, season, closet: garments.length, families: {} };
const families = out.families as Record<string, unknown>;

for (const family of fams) {
  const R: Record<string, unknown> = { family };
  const today: string[][] = [];
  for (let k = 1; k <= 1; k += 1) {
    const state = { garments, journal: [], thisWeek: [], drop: null, taste, looks: [], avoid: {}, reshuffleCount: k, skipCount: 0 };
    const picked = pickDropIds(state as never, { weather, occasion: family as never, today: "2026-12-10" });
    if (picked.ids?.length) today.push(picked.ids);
    R.todayFirst = { ids: picked.ids, names: nm(picked.ids ?? []), noJacket: picked.noJacket === true };
  }
  R.today = today.length > 0 ? "Y" : "N";
  const blocked = style.familyLookBlocked(garments, { occasion: family, season, weatherF: f, wet: false, highF, taste });
  let cards: string[][] = [];
  if (!blocked) {
    let rotation = emptyRotation();
    const pin = sittingPieceId(garments);
    const built = det.weekRotationRow(garments, { occasion: family, season, color: null, weatherF: f, conditions, taste, rotation, cap: 8, salt: 0, pin } as never);
    const week = det
      .capScreenLooks(lb.realWeekLooks(lb.looksFromRows(built.looks, family as never, built.demoted), new Set(garments.map((g) => g.id))))
      .map((look) => [...look.garmentIds]);
    rotation = advanceRotation(rotation, {
      page: built.looks.map((look) => look.map((g) => g.id)),
      closet: garments.map((g) => g.id),
      eligible: det.rotationEligible(garments, season, taste).map((g) => g.id),
      alike: new Map(garments.map((g) => [g.id, tk(g)])),
    }).next;
    const leadIds = week.map((ids) => weekLeadPiece(ids.map((id) => byId.get(id)).filter((g): g is NonNullable<typeof g> => Boolean(g)))?.id).filter((id): id is string => Boolean(id));
    const found = det.visibleDetectors(garments, { occasion: family, season, color: null, weatherF: f, conditions, salt: 0 } as never);
    const shoePrior = { cards: week.length, sneakers: week.filter((ids) => ids.some((id) => sneakerPiece(byId.get(id)!))).length };
    const shown = det.rowWays(found, garments, {
      occasion: family,
      season,
      color: null,
      weatherF: f,
      conditions,
      salt: 0,
      onScreen: week.flat(),
      leadIds,
      rotation,
      stuck: new Set(built.unpairable.map((g) => g.id)),
      pin,
      shoePrior,
    } as never);
    const rows = shown.flatMap((way) => ((way.looks as Record<string, { id: string }[][] | undefined>)[family] ?? []).map((look) => look.map((g) => g.id)));
    cards = [...week, ...rows];
  }
  R.blocked = blocked;
  R.engineLooks = cards.length;
  const started = performance.now();
  const seed = cards.map((ids) => ids.map((id) => byId.get(id)).filter((g): g is NonNullable<typeof g> => Boolean(g)));
  const book = bookSupply(garments, family as never, weather, { season, taste, seed, widen: true });
  const heroes = new Set(
    book.looks.map((look) => {
      const lead = leadPiece(look);
      return lead ? tk(lead) : "";
    }),
  );
  const strictHard = book.looks.map((look) => legal.ruleHits(look, { occasion: family, season, weatherF: f, conditions, pool: garments, taste } as never).hard);
  const bottoms = book.looks.map((look) => look.find((g) => style.slotOf(g) === "bottom")?.id);
  const bottomCounts = new Map<string, number>();
  for (const id of bottoms) if (id) bottomCounts.set(id, (bottomCounts.get(id) ?? 0) + 1);
  const combos = book.looks.map((look) => [...look.map((g) => g.id)].sort().join("|"));
  R.book = {
    n: book.looks.length,
    heroes: heroes.size,
    ms: Math.round(performance.now() - started),
    tried: book.tried,
    hard: strictHard.filter((hits) => hits.length),
    hardBesidesFamily: strictHard.map((hits) => hits.filter((id) => id !== "FAMILY")).filter((hits) => hits.length),
    repeatedCombo: combos.length !== new Set(combos).size,
    bottomOver2: [...bottomCounts.values()].some((n) => n > 2),
    other: book.looks.some((look) => look.some((g) => g.category === "other" || garments.find((row) => row.id === g.id)?.category === "other")),
    looks: book.looks.map((look) => look.map((g) => g.name).join(" | ")),
  };
  if (withSupply) {
    const join = (g: (typeof garments)[number]) => sf.pieceCanJoin(g, family as never, style.slotOf(g), temp);
    const tops = garments.filter((g) => style.slotOf(g) === "top" || style.slotOf(g) === "dress");
    const bottomsAll = garments.filter((g) => style.slotOf(g) === "bottom");
    const shoes = garments.filter((g) => style.slotOf(g) === "footwear");
    let bareLegal = 0;
    const ctx = { occasion: family, season, weatherF: f, conditions, pool: garments, taste };
    for (const top of tops.filter(join)) {
      for (const bottom of bottomsAll.filter(join)) {
        for (const shoe of shoes.filter(join)) {
          const bare = [top, bottom, shoe];
          if (sf.lookFitsFamily(bare, family as never, style.slotOf, temp) && legal.ruleHits(bare, ctx as never).hard.length === 0) bareLegal += 1;
        }
      }
    }
    R.bareLegal = bareLegal;
  }
  families[family] = R;
  console.error(family, R.today, (R.book as { n: number }).n, (R.book as { heroes: number }).heroes, (R.book as { ms: number }).ms);
}
console.log(JSON.stringify(out, null, 1));
