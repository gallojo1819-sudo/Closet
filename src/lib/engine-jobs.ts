/**
 * The engine calls the pages used to run on the click. The worker and the
 * main-thread fallback both go through here, so a reply is the same answer
 * the page used to compute inline. Node tests keep calling the functions directly.
 */
import { rowWays, visibleDetectors, warmCellBook, weekRotationRow, type Way } from "./detectors.ts";
import { pickDropIds, type PickOpts, type PickResult, type PickState } from "./drop-pick.ts";
import { buildReshuffleRow, buildWeek } from "./lookbook.ts";
import type { Rotation } from "./rotation.ts";
import { familyLookBlocked } from "./style.ts";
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

export type IdeaRowsResult = { ways: Way[]; shown: Way[] };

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
        return { ways: [way], shown: [way] };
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
      });
      return { ways: found, shown };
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
