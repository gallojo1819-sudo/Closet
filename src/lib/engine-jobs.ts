/**
 * The engine calls the pages used to run on the click. The worker and the
 * main-thread fallback both go through here, so a reply is the same answer
 * the page used to compute inline. Node tests keep calling the functions directly.
 */
import { rowWays, visibleDetectors, warmCellBook, weekRotationRow, type Way } from "./detectors.ts";
import { pickDropIds, type PickOpts, type PickResult, type PickState } from "./drop-pick.ts";
import { buildReshuffleRow, buildWeek } from "./lookbook.ts";
import { bookSupply } from "./lookbook-supply.ts";
import type { Rotation } from "./rotation.ts";
import { familyLookBlocked } from "./style.ts";
import { isStyleFamily } from "./style-family.ts";
import type { TasteMemory } from "./taste.ts";
import type { Garment, Look, Occasion, Season, WeatherSnap } from "./types.ts";
import type { House } from "./houses.ts";

export type { PickOpts, PickResult, PickState };

type Conditions = { highF?: number; wet?: boolean; windy?: boolean };

export type WeekJobResult = {
  looks: string[][];
  demoted: number[];
  unpairable: string[];
  leads: string[];
  waived: string[][];
};

export type IdeaRowsResult = { ways: Way[]; shown: Way[]; book?: string[][]; baseBook?: string[][] };

type CountPairs = [string, number][];

export type EngineJob =
  | { kind: "pickDropIds"; state: PickState; opts: PickOpts }
  | {
      kind: "dressWeek";
      garments: Garment[];
      ctx: {
        occasion: string;
        season: Season | string;
        color: string | null;
        weatherF?: number;
        conditions?: Conditions;
        taste?: TasteMemory;
        rotation: Rotation;
        stuck?: string[];
        cap: number;
        pin: string | null;
        experiment?: boolean;
        wardrobe?: "mens" | "womens" | "both";
      };
    }
  | {
      kind: "ideaRows";
      garments: Garment[];
      detect: {
        occasion: string;
        season: Season | string;
        color: string | null;
        weatherF?: number;
        conditions?: Conditions;
        salt: number;
      };
      row: {
        occasion: string;
        season: Season | string;
        color: string | null;
        weatherF?: number;
        conditions?: Conditions;
        salt: number;
        onScreen: string[];
        leadIds: string[];
        suggested: [string, string][];
        rotation: Rotation;
        stuck?: string[];
        pin: string | null;
        shoePrior: { cards: number; sneakers: number };
        /** Week-card ids, in order. The book seeds from these, then the idea rows. */
        seed?: string[][];
        taste?: TasteMemory;
        /** True when weatherF is a measured reading or a frozen high, not a season bucket. */
        measured?: boolean;
        experiment?: boolean;
        wardrobe?: "mens" | "womens" | "both";
      };
    }
  | { kind: "warmCellBook"; garments: Garment[]; season: Season; weatherF?: number; conditions?: Conditions }
  | {
      kind: "buildWeek";
      garments: Garment[];
      today?: string;
      opts: { excludeKeys?: string[]; usedCount?: CountPairs; house?: House };
    }
  | {
      kind: "buildReshuffleRow";
      garments: Garment[];
      occasion: Occasion;
      opts: {
        house?: House;
        season?: Season;
        excludeKeys?: string[];
        usedCount?: CountPairs;
        replacing?: Look[];
        cap?: number;
        salt?: number;
        weather?: WeatherSnap;
        mustInclude?: string[];
        color?: string | null;
        taste?: TasteMemory;
        today?: string;
        wardrobe?: "mens" | "womens" | "both";
      };
    };

function blockedWeek(garments: Garment[], occasion: string, season: Season | string, weatherF?: number, conditions?: Conditions, taste?: TasteMemory): boolean {
  return familyLookBlocked(garments, {
    occasion,
    season,
    weatherF,
    wet: conditions?.wet,
    highF: conditions?.highF,
    taste,
  });
}

function ideaLooks(shown: readonly Way[], occasion: string): Garment[][] {
  return shown.flatMap((way) => {
    const lists = (way.looks as Partial<Record<string, Garment[][] | undefined>>)[occasion];
    return lists ?? [];
  });
}

/**
 * The family's book, computed here so the worker and the inline fallback share it.
 * Undefined when the chapter is not a style family.
 */
function familyBook(
  garments: Garment[],
  row: Extract<EngineJob, { kind: "ideaRows" }>["row"],
  shown: readonly Way[],
): { book: string[][]; baseBook: string[][] } | undefined {
  const occasion = String(row.occasion);
  if (!isStyleFamily(occasion)) return undefined;
  const byId = new Map(garments.map((g) => [g.id, g]));
  const seeded = (row.seed ?? [])
    .map((ids) => ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)))
    .filter((look) => look.length >= 3 || ((row.wardrobe === "womens" || row.wardrobe === "both") && look.length >= 2));
  const high = row.conditions?.highF;
  const weather: WeatherSnap = {
    f: typeof row.weatherF === "number" ? row.weatherF : typeof high === "number" ? high : 68,
    label: "Lookbook",
    code: 0,
    ...(row.measured || typeof high === "number" ? { measured: true as const } : {}),
    ...(typeof high === "number" ? { highF: high } : {}),
    ...(typeof row.conditions?.wet === "boolean" ? { wet: row.conditions.wet } : {}),
    ...(typeof row.conditions?.windy === "boolean" ? { windy: row.conditions.windy } : {}),
  };
  const supplied = bookSupply(garments, occasion, weather, {
    season: (row.season || "fall") as Season,
    taste: row.taste,
    seed: [...seeded, ...ideaLooks(shown, occasion)],
    widen: true,
    color: row.color,
    ...(row.experiment ? { experiment: true as const } : {}),
    ...(row.wardrobe === "womens" || row.wardrobe === "both" ? { wardrobe: row.wardrobe } : {}),
  });
  return {
    book: supplied.looks.map((look) => look.map((g) => g.id)),
    baseBook: supplied.baseLooks.map((look) => look.map((g) => g.id)),
  };
}

/** The empty "Your usual" row a blocked winter family already returns. */
function emptyUsual(occasion: string, season: string): Way {
  const occ = occasion.charAt(0).toUpperCase() + occasion.slice(1);
  const sea = season.charAt(0).toUpperCase() + season.slice(1);
  return {
    id: "usual",
    title: "Your usual",
    pieces: [],
    looks: {},
    counts: { weekday: 0, out: 0, weekend: 0, travel: 0, comfy: 0 },
    usual: true,
    reason: `${occ} · ${sea} still needs a jacket, and none of these jackets finish a look.`,
  };
}

export function runEngineJob(job: EngineJob): PickResult | WeekJobResult | IdeaRowsResult | { warmed: true } | Look[] {
  switch (job.kind) {
    case "pickDropIds":
      return pickDropIds(job.state, job.opts);
    case "dressWeek": {
      if (blockedWeek(job.garments, job.ctx.occasion, job.ctx.season, job.ctx.weatherF, job.ctx.conditions, job.ctx.taste)) {
        return { looks: [], demoted: [], unpairable: [], leads: [], waived: [] };
      }
      const built = weekRotationRow(job.garments, {
        occasion: job.ctx.occasion,
        season: job.ctx.season,
        color: job.ctx.color,
        weatherF: job.ctx.weatherF,
        conditions: job.ctx.conditions,
        taste: job.ctx.taste,
        rotation: job.ctx.rotation,
        stuck: job.ctx.stuck ? new Set(job.ctx.stuck) : undefined,
        cap: job.ctx.cap,
        pin: job.ctx.pin,
        ...(job.ctx.experiment ? { experiment: true as const } : {}),
        ...(job.ctx.wardrobe === "womens" || job.ctx.wardrobe === "both" ? { wardrobe: job.ctx.wardrobe } : {}),
      });
      return {
        looks: built.looks.map((look) => look.map((g) => g.id)),
        demoted: built.demoted,
        unpairable: built.unpairable.map((g) => g.id),
        leads: built.leads,
        waived: built.waived,
      };
    }
    case "ideaRows": {
      if (blockedWeek(job.garments, job.row.occasion, job.row.season, job.row.weatherF, job.row.conditions)) {
        const way = emptyUsual(String(job.row.occasion), String(job.row.season));
        const packed = familyBook(job.garments, job.row, [way]);
        return packed !== undefined ? { ways: [way], shown: [way], book: packed.book, baseBook: packed.baseBook } : { ways: [way], shown: [way] };
      }
      const found = visibleDetectors(job.garments, job.detect);
      const shown = rowWays(found, job.garments, {
        occasion: job.row.occasion,
        season: job.row.season,
        color: job.row.color,
        weatherF: job.row.weatherF,
        conditions: job.row.conditions,
        salt: job.row.salt,
        onScreen: job.row.onScreen,
        leadIds: job.row.leadIds,
        suggested: new Map(job.row.suggested),
        rotation: job.row.rotation,
        stuck: job.row.stuck ? new Set(job.row.stuck) : undefined,
        pin: job.row.pin,
        shoePrior: job.row.shoePrior,
        ...(job.row.experiment ? { experiment: true as const } : {}),
      });
      const packed = familyBook(job.garments, job.row, shown);
      return packed !== undefined ? { ways: found, shown, book: packed.book, baseBook: packed.baseBook } : { ways: found, shown };
    }
    case "warmCellBook":
      warmCellBook(job.garments, job.season, job.weatherF, job.conditions);
      return { warmed: true };
    case "buildWeek":
      return buildWeek(job.garments, job.today, {
        excludeKeys: job.opts.excludeKeys,
        usedCount: job.opts.usedCount ? new Map(job.opts.usedCount) : undefined,
        house: job.opts.house,
      });
    case "buildReshuffleRow":
      return buildReshuffleRow(job.garments, job.occasion, {
        ...job.opts,
        usedCount: job.opts.usedCount ? new Map(job.opts.usedCount) : undefined,
      });
    default: {
      const never: never = job;
      return never;
    }
  }
}
