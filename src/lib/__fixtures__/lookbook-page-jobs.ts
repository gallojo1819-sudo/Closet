/**
 * Lookbook page builds the redress / header / cross-row tests share. Each job is one
 * chapter (or a thin-closet usual page). Workers run jobs in parallel; the cache on
 * disk is keyed by the job, so four test files do not rebuild the same closet.
 */
import {
  capScreenLooks,
  renderedSectionLooks,
  rotationEligible,
  rowWays,
  sectionRows,
  twinGroups,
  twinKey,
  visibleDetectors,
  weekRotationRow,
} from "../detectors.ts";
import { looksFromRows, realWeekLooks } from "../lookbook.ts";
import { screenLookCount } from "../lookbook-status.ts";
import { advanceRotation, emptyRotation, rotationLookKey, type Rotation } from "../rotation.ts";
import { STORED_OCCASIONS, type Garment, type Look, type Occasion, type Season } from "../types.ts";
import { liveSnapshot, testCloset } from "./snapshot.ts";

export type PageJob =
  | { suite: "crossrow"; occasion: Occasion }
  | { suite: "header"; occasion: Occasion; closet: "full" | "thin" | "thinNoBottom" }
  | { suite: "fill"; occasion: Occasion; season: Season; taps: number }
  | { suite: "rowdupe"; occasion: Occasion }
  | { suite: "live"; occasion: Occasion }
  | { suite: "rotation"; occasion: Occasion };

const ALL: Occasion[] = STORED_OCCASIONS.map((o) => o.id);
const WEEK = 8;
const ids = (look: readonly Garment[]) => look.map((g) => g.id);

const THIN_IDS = ["g_oimadifuvalb", "g_j4qu90fgv347", "g_1zteshjh31ac", "g_v3ovns4bv344", "g_8nrtffa2s13s"];

function freezeClock(iso: string): void {
  const fixed = Date.parse(iso);
  const Original = Date;
  function PatchedDate(...args: unknown[]) {
    if (!new.target) return new Original(fixed).toString();
    if (args.length === 0) return new Original(fixed);
    return new Original(...(args as ConstructorParameters<typeof Date>));
  }
  PatchedDate.now = () => fixed;
  PatchedDate.parse = Original.parse.bind(Original);
  PatchedDate.UTC = Original.UTC.bind(Original);
  PatchedDate.prototype = Original.prototype;
  Object.setPrototypeOf(PatchedDate, Original);
  globalThis.Date = PatchedDate as DateConstructor;
}

function rowdupeCloset(): Garment[] {
  const stored = testCloset;
  const trousers = stored.find((g) => /\btrousers\b/i.test(g.name) && g.category !== "outerwear")!;
  const photo = "sha256-dupe-trousers-photo";
  const dupes: Garment[] = [
    { ...trousers, id: "g_dupe_trousers_wool", name: "light grey pleated trousers", colors: ["light grey"], material: "wool", fileHash: photo },
    { ...trousers, id: "g_dupe_trousers_none", name: "light grey pleated trousers", colors: ["light grey"], material: "", fileHash: photo },
  ];
  const denim = stored.find((g) => g.name === "light blue denim jacket")!;
  const denimTwin: Garment = { ...denim, id: "g_dupe_denim_jacket", name: "Light Blue denim jacket" };
  return [...stored, ...dupes, denimTwin];
}

function headerCloset(kind: "full" | "thin" | "thinNoBottom"): Garment[] {
  if (kind === "full") return testCloset;
  const thin = THIN_IDS.map((id) => testCloset.find((g) => g.id === id)!);
  return kind === "thin" ? thin : thin.filter((g) => g.category !== "bottom");
}

export function allPageJobs(): PageJob[] {
  const jobs: PageJob[] = [];
  for (const occasion of ALL) {
    jobs.push({ suite: "crossrow", occasion });
    jobs.push({ suite: "header", occasion, closet: "full" });
    jobs.push({ suite: "fill", occasion, season: "fall", taps: 6 });
    jobs.push({ suite: "rowdupe", occasion });
    jobs.push({ suite: "live", occasion });
    jobs.push({ suite: "rotation", occasion });
  }
  jobs.push({ suite: "header", occasion: "weekend", closet: "thin" });
  jobs.push({ suite: "header", occasion: "weekend", closet: "thinNoBottom" });
  jobs.push({ suite: "fill", occasion: "weekend", season: "winter", taps: 2 });
  return jobs;
}

export function jobKey(job: PageJob): string {
  switch (job.suite) {
    case "crossrow":
    case "rowdupe":
    case "live":
    case "rotation":
      return `${job.suite}-${job.occasion}`;
    case "header":
      return `header-${job.closet}-${job.occasion}`;
    case "fill":
      return `fill-${job.occasion}-${job.season}-${job.taps}`;
    default: {
      const _never: never = job;
      return _never;
    }
  }
}

export function runPageJob(job: PageJob): unknown {
  switch (job.suite) {
    case "crossrow":
      freezeClock("2026-10-14T15:00:00.000Z");
      return simulateCrossrow(job.occasion);
    case "header":
      freezeClock("2026-10-13T15:00:00.000Z");
      return simulateHeader(headerCloset(job.closet), job.occasion);
    case "fill":
      freezeClock("2026-10-09T15:00:00.000Z");
      return simulateFill(job.occasion, job.taps, job.season);
    case "rowdupe":
      freezeClock("2026-10-13T15:00:00.000Z");
      return simulateRowdupe(job.occasion);
    case "live":
      freezeClock("2026-10-09T15:00:00.000Z");
      return simulateLive(job.occasion);
    case "rotation":
      freezeClock("2026-10-09T15:00:00.000Z");
      return simulateRotation(job.occasion);
    default: {
      const _never: never = job;
      return _never;
    }
  }
}

function simulateCrossrow(occasion: Occasion) {
  const CLOSET = testCloset;
  const BY_ID = new Map(CLOSET.map((g) => [g.id, g]));
  const TWINS = twinGroups(CLOSET);
  const KEY = new Map(CLOSET.map((g) => [g.id, TWINS.key(g)]));
  const TODAY = "2026-10-14";
  const SEASON: Season = "fall";
  const PAGES = 6;
  const closet = CLOSET.map((g) => g.id);
  const eligible = rotationEligible(CLOSET, SEASON).map((g) => g.id);
  let rotation: Rotation = emptyRotation();
  let stuck = new Set<string>();
  const pages: unknown[] = [];
  const shown = new Set<string>();
  let shownBy5: string[] = [];
  for (let n = 1; n <= PAGES; n += 1) {
    const week = weekRotationRow(CLOSET, { occasion, season: SEASON, rotation, cap: WEEK, today: TODAY, stuck });
    stuck = new Set(week.unpairable.map((g) => g.id));
    rotation = advanceRotation(rotation, { page: week.looks.map(ids), closet, eligible, stuck, alike: KEY }).next;
    const found = visibleDetectors(CLOSET, { occasion, season: SEASON });
    const ways = rowWays(found, CLOSET, {
      occasion,
      season: SEASON,
      salt: n - 1,
      onScreen: week.looks.flatMap(ids),
      leadIds: week.leads,
      today: TODAY,
      rotation,
      stuck,
    });
    const rows = ways.map((way) => ({
      id: way.id,
      title: way.title,
      looks: way.looks[occasion] ?? [],
      relaxed: Boolean(way.relaxed),
      waived: way.waived ?? [],
    }));
    rotation = advanceRotation(rotation, { page: rows.flatMap((row) => row.looks).map(ids), closet, eligible, stuck, alike: KEY }).next;
    const page = [...week.looks, ...rows.flatMap((row) => row.looks)];
    for (const g of page.flat()) shown.add(KEY.get(g.id)!);
    if (n === 5) shownBy5 = [...shown];
    pages.push({ n, week: week.looks, weekWaived: week.waived, weekLeads: week.leads, rows, page, stuck: [...stuck] });
  }
  const last = weekRotationRow(CLOSET, { occasion, season: SEASON, rotation, cap: 0, today: TODAY, stuck });
  const unpairable = last.unpairable.map((g) => g.id);
  const pairable = eligible.filter((id) => !unpairable.includes(id));
  const groups = (category: Garment["category"]) =>
    new Set(pairable.filter((id) => BY_ID.get(id)!.category === category).map((id) => KEY.get(id)!)).size;
  const CORE = ["top", "bottom", "footwear"] as const;
  return {
    occasion,
    pages,
    eligible,
    unpairable,
    shoeGroups: groups("footwear"),
    coreGroups: Math.min(...CORE.map(groups)),
    shownBy5,
  };
}

function simulateHeader(closet: Garment[], occasion: Occasion) {
  const TODAY = "2026-10-13";
  const SEASON: Season = "fall";
  const PAGES = 6;
  const byId = new Map(closet.map((g) => [g.id, g]));
  const owned = new Set(byId.keys());
  const piecesFor = (look: Look) => look.garmentIds.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
  const closetIds = closet.map((g) => g.id);
  const eligible = rotationEligible(closet, SEASON).map((g) => g.id);
  const alike = new Map(closet.map((g) => [g.id, twinKey(g)]));
  let rotation: Rotation = emptyRotation();
  let stuck = new Set<string>();
  const out: unknown[] = [];
  for (let n = 1; n <= PAGES; n += 1) {
    const built = weekRotationRow(closet, { occasion, season: SEASON, rotation, cap: WEEK, today: TODAY, stuck });
    stuck = new Set(built.unpairable.map((g) => g.id));
    rotation = advanceRotation(rotation, { page: built.looks.map(ids), closet: closetIds, eligible, stuck, alike }).next;
    const cards = capScreenLooks(realWeekLooks(looksFromRows(built.looks, occasion, built.demoted), owned));
    const weekRendered = cards.filter((look) => !look.gate && !look.needsPieces && piecesFor(look).length >= 3).length;
    const found = visibleDetectors(closet, { occasion, season: SEASON });
    const shown = rowWays(found, closet, {
      occasion,
      season: SEASON,
      salt: n - 1,
      onScreen: cards.flatMap((look) => look.garmentIds),
      today: TODAY,
      rotation,
      stuck,
    });
    rotation = advanceRotation(rotation, {
      page: shown.flatMap((way) => (way.looks[occasion] ?? []).map(ids)),
      closet: closetIds,
      eligible,
      stuck,
      alike,
    }).next;
    const section = renderedSectionLooks(shown, occasion);
    const header = screenLookCount(
      cards.map((look) => (look.gate || look.needsPieces ? [] : piecesFor(look))),
      section,
    );
    const plan = sectionRows(shown, occasion);
    out.push({
      n,
      shown,
      header,
      weekRendered,
      sectionCounted: section.length,
      rows: plan.rows.map((row) => ({ id: row.id, title: row.title, cards: row.looks.length })),
      usual: Boolean(plan.usual),
    });
  }
  return out;
}

function simulateFill(occasion: Occasion, taps: number, season: Season) {
  const CLOSET = testCloset;
  const BY_ID = new Map(CLOSET.map((g) => [g.id, g]));
  const TWINS = twinGroups(CLOSET);
  const KEY = new Map(CLOSET.map((g) => [g.id, TWINS.key(g)]));
  const TODAY = "2026-10-09";
  const closet = CLOSET.map((g) => g.id);
  const eligible = rotationEligible(CLOSET, season).map((g) => g.id);
  let rotation: Rotation = emptyRotation();
  let stuck = new Set<string>();
  const out: unknown[] = [];
  const shownEver = new Set<string>();
  const shownBy: [number, string[]][] = [];
  const CORE_SLOTS = ["top", "bottom", "footwear"] as const;
  const coreTwins = (allowed: readonly string[]) =>
    Math.min(...CORE_SLOTS.map((category) => new Set(allowed.filter((id) => BY_ID.get(id)!.category === category).map((id) => KEY.get(id)!)).size));
  for (let n = 1; n <= taps; n += 1) {
    const t0 = performance.now();
    const week = weekRotationRow(CLOSET, { occasion, season, rotation, cap: WEEK, today: TODAY, stuck });
    stuck = new Set(week.unpairable.map((g) => g.id));
    let adv = advanceRotation(rotation, { page: week.looks.map(ids), closet, eligible, stuck, alike: KEY });
    rotation = adv.next;
    let reset = adv.reset;
    const found = visibleDetectors(CLOSET, { occasion, season });
    const ways = rowWays(found, CLOSET, {
      occasion,
      season,
      onScreen: week.looks.flatMap(ids),
      today: TODAY,
      rotation,
      stuck,
    });
    const rows = ways.map((way) => ({ id: way.id, title: way.title, looks: way.looks[occasion] ?? [], relaxed: Boolean(way.relaxed) }));
    adv = advanceRotation(rotation, { page: rows.flatMap((row) => row.looks).map(ids), closet, eligible, stuck, alike: KEY });
    rotation = adv.next;
    reset = reset || adv.reset;
    const page = [...week.looks, ...rows.flatMap((row) => row.looks)];
    const pieces = new Set(page.flat().map((g) => g.id));
    for (const id of pieces) shownEver.add(id);
    shownBy.push([n, [...shownEver]]);
    const allowed = eligible.filter((id) => !stuck.has(id));
    out.push({
      n,
      week: week.looks,
      demoted: week.demoted,
      rows,
      page,
      pieces: [...pieces],
      allowed,
      stuck: [...stuck],
      allowedTwins: [...new Set(allowed.map((id) => KEY.get(id)!))],
      coveredAllowed: allowed.filter((id) => shownEver.has(id)).length,
      reset,
      ms: Math.round(performance.now() - t0),
    });
  }
  const last = weekRotationRow(CLOSET, { occasion, season, rotation, cap: 0, today: TODAY, stuck });
  const unpairable = last.unpairable.map((g) => g.id);
  const pairable = eligible.filter((id) => !unpairable.includes(id));
  return { occasion, season, taps: out, eligible, unpairable, pairableCore: coreTwins(pairable), shownBy };
}

function simulateRowdupe(occasion: Occasion) {
  const CLOSET = rowdupeCloset();
  const BY_ID = new Map(CLOSET.map((g) => [g.id, g]));
  const TWINS = twinGroups(CLOSET);
  const ALIKE = new Map(CLOSET.map((g) => [g.id, TWINS.key(g)]));
  const TODAY = "2026-10-13";
  const SEASON: Season = "fall";
  const PAGES = 6;
  const closet = CLOSET.map((g) => g.id);
  const eligible = rotationEligible(CLOSET, SEASON).map((g) => g.id);
  let rotation: Rotation = emptyRotation();
  let stuck = new Set<string>();
  const out: unknown[] = [];
  let prev = new Set<string>();
  for (let n = 1; n <= PAGES; n += 1) {
    const week = weekRotationRow(CLOSET, { occasion, season: SEASON, rotation, cap: WEEK, today: TODAY, stuck });
    stuck = new Set(week.unpairable.map((g) => g.id));
    rotation = advanceRotation(rotation, { page: week.looks.map(ids), closet, eligible, stuck, alike: ALIKE }).next;
    const found = visibleDetectors(CLOSET, { occasion, season: SEASON });
    const ways = rowWays(found, CLOSET, {
      occasion,
      season: SEASON,
      salt: n - 1,
      onScreen: week.looks.flatMap(ids),
      today: TODAY,
      rotation,
      stuck,
    });
    const rows = ways.map((way) => ({
      id: way.id,
      title: way.title,
      looks: way.looks[occasion] ?? [],
      relaxed: Boolean(way.relaxed),
    }));
    rotation = advanceRotation(rotation, { page: rows.flatMap((row) => row.looks).map(ids), closet, eligible, stuck, alike: ALIKE }).next;
    const page = [...week.looks, ...rows.flatMap((row) => row.looks)];
    const twins = new Set(page.flat().map((g) => TWINS.key(g)));
    const weekPieces = week.looks.map((look) => ids(look).map((id) => BY_ID.get(id)).filter(Boolean));
    const section = renderedSectionLooks(ways, occasion);
    out.push({
      n,
      week: week.looks,
      rows,
      page,
      twins: [...twins],
      fresh: [...twins].filter((key) => !prev.has(key)).length,
      header: screenLookCount(weekPieces, section),
      weekRendered: weekPieces.filter((pieces) => pieces.length >= 3).length,
      sectionRendered: section.length,
      stuck: [...stuck],
    });
    prev = twins;
  }
  const last = weekRotationRow(CLOSET, { occasion, season: SEASON, rotation, cap: 0, today: TODAY, stuck });
  const unpairable = new Set(last.unpairable.map((g) => g.id));
  const shoeGroups = new Set(
    CLOSET.filter((g) => g.category === "footwear" && eligible.includes(g.id) && !unpairable.has(g.id)).map((g) => TWINS.key(g)),
  ).size;
  return { pages: out, shoeGroups, eligible };
}

function simulateLive(occasion: Occasion) {
  const CLOSET = liveSnapshot;
  const TWINS = twinGroups(CLOSET);
  const KEY = new Map(CLOSET.map((g) => [g.id, TWINS.key(g)]));
  const TODAY = "2026-10-09";
  const SEASON: Season = "fall";
  const TAPS = 6;
  const closet = CLOSET.map((g) => g.id);
  const eligible = rotationEligible(CLOSET, SEASON).map((g) => g.id);
  let rotation: Rotation = emptyRotation();
  let stuck = new Set<string>();
  const out: unknown[] = [];
  const shownTwins = new Set<string>();
  const shownTwinsBy: [number, string[]][] = [];
  let prev = new Set<string>();
  for (let n = 1; n <= TAPS; n += 1) {
    const t0 = performance.now();
    const week = weekRotationRow(CLOSET, { occasion, season: SEASON, rotation, cap: WEEK, today: TODAY, stuck });
    stuck = new Set(week.unpairable.map((g) => g.id));
    let adv = advanceRotation(rotation, { page: week.looks.map(ids), closet, eligible, stuck, alike: KEY });
    rotation = adv.next;
    let reset = adv.reset;
    const found = visibleDetectors(CLOSET, { occasion, season: SEASON });
    const ways = rowWays(found, CLOSET, {
      occasion,
      season: SEASON,
      onScreen: week.looks.flatMap(ids),
      today: TODAY,
      rotation,
      stuck,
    });
    const rows = ways.map((way) => ({
      id: way.id,
      title: way.title,
      looks: way.looks[occasion] ?? [],
      relaxed: Boolean(way.relaxed),
    }));
    adv = advanceRotation(rotation, { page: rows.flatMap((row) => row.looks).map(ids), closet, eligible, stuck, alike: KEY });
    rotation = adv.next;
    reset = reset || adv.reset;
    const page = [...week.looks, ...rows.flatMap((row) => row.looks)];
    const pieces = new Set(page.flat().map((g) => g.id));
    const twins = new Set(page.flat().map((g) => KEY.get(g.id)!));
    const newTwins = [...twins].filter((key) => !shownTwins.has(key)).length;
    for (const key of twins) shownTwins.add(key);
    shownTwinsBy.push([n, [...shownTwins]]);
    const allowedTwins = new Set(eligible.filter((id) => !stuck.has(id)).map((id) => KEY.get(id)!));
    out.push({
      n,
      week: week.looks,
      demoted: week.demoted,
      rows,
      page,
      pieces: [...pieces],
      twins: [...twins],
      allowedTwins: [...allowedTwins],
      stuck: [...stuck],
      fresh: [...pieces].filter((id) => !prev.has(id)).length,
      newTwins,
      reset,
      ms: Math.round(performance.now() - t0),
    });
    prev = pieces;
  }
  return { occasion, taps: out, eligible, shownTwinsBy };
}

function simulateRotation(occasion: Occasion) {
  const FIXTURE = testCloset;
  const GROUPS = twinGroups(FIXTURE);
  const KEY = new Map(FIXTURE.map((g) => [g.id, GROUPS.key(g)]));
  const TODAY = "2026-10-09";
  const SEASON: Season = "fall";
  const REDRESSES = 5;
  const closet = FIXTURE.map((g) => g.id);
  const eligible = rotationEligible(FIXTURE, SEASON).map((g) => g.id);
  let rotation: Rotation = emptyRotation();
  let stuck = new Set<string>();
  const pages: unknown[] = [];
  const shownEver = new Set<string>();
  const shownBy: [number, string[]][] = [];
  for (let n = 1; n <= REDRESSES; n += 1) {
    const week = weekRotationRow(FIXTURE, { occasion, season: SEASON, rotation, cap: 8, today: TODAY, stuck });
    stuck = new Set(week.unpairable.map((g) => g.id));
    let adv = advanceRotation(rotation, { page: week.looks.map(ids), closet, eligible, stuck, alike: KEY });
    rotation = adv.next;
    let reset = adv.reset;
    const found = visibleDetectors(FIXTURE, { occasion, season: SEASON });
    const ways = rowWays(found, FIXTURE, {
      occasion,
      season: SEASON,
      onScreen: week.looks.flatMap(ids),
      today: TODAY,
      rotation,
      stuck,
    });
    const rows = ways.map((way) => ({ id: way.id, title: way.title, looks: way.looks[occasion] ?? [], relaxed: Boolean(way.relaxed) }));
    adv = advanceRotation(rotation, { page: rows.flatMap((row) => row.looks).map(ids), closet, eligible, stuck, alike: KEY });
    rotation = adv.next;
    reset = reset || adv.reset;
    const page = [...week.looks, ...rows.flatMap((row) => row.looks)];
    for (const g of page.flat()) shownEver.add(g.id);
    shownBy.push([n, [...shownEver]]);
    pages.push({ n, week: week.looks, demoted: week.demoted, rows, keys: page.map((l) => rotationLookKey(ids(l))), reset });
  }
  const last = weekRotationRow(FIXTURE, { occasion, season: SEASON, rotation, cap: 0, today: TODAY, stuck });
  return { occasion, pages, eligible, unpairable: last.unpairable.map((g) => g.id), shownBy };
}
