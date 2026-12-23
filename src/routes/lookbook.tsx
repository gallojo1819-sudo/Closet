import { startTransition, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckMyFitButton } from "@/components/check-my-fit/check-my-fit-button";
import { TailorCheckButton } from "@/components/tailor-check/tailor-check-button";
import { ExperimentSwitch } from "@/components/closet/experiment-switch";
import { TasteButtons } from "@/components/closet/taste-buttons";
import { DetectorSections } from "@/components/closet/detector-sections";
import { BookView } from "@/components/closet/lookbook-book";
import { IdleMount } from "@/components/closet/idle-mount";
import { LookBuilder } from "@/components/closet/look-builder";
import { LookCollage } from "@/components/closet/look-collage";
import { LookKit, OnYouCover } from "@/components/closet/look-kit";
import { TuckNote } from "@/components/closet/tuck-note";
import { LookSheet } from "@/components/closet/look-sheet";
import { LookSkeleton, RackSkeleton } from "@/components/closet/look-skeleton";
import { Overlay } from "@/components/closet/overlay";
import { GarmentTile } from "@/components/closet/tile";
import { rackLine, sittingPieceId } from "@/lib/gaps";
import { draftStamp, effectiveIds, readJacketDraft, subscribeJacketDrafts, jacketDraftVersion } from "@/lib/jacket-draft";
import { lastResortNote } from "@/lib/jacket-edit";
import { assistantConditions, pageJacketWeather } from "@/lib/jacket-weather";
import { useTryOnCacheKey } from "@/lib/try-on-cache";
import { useImageSrc } from "@/lib/use-image";
import {
  capScreenLooks,
  detectorTitle,
  lastSuggested,
  renderedSectionLooks,
  rotationEligible,
  twinGroups,
  type Way,
} from "@/lib/detectors";
import { engineCacheReady } from "@/lib/engine-cache";
import { useExperiment } from "@/lib/experiment";
import { isOnePiece, lookIsShown, womenswearOn } from "@/lib/one-piece";
import { useCurrentWardrobeMode } from "@/lib/wardrobe-mode";
import { runInEngine } from "@/lib/engine-client";
import type { IdeaRowsResult, WeekJobResult } from "@/lib/engine-jobs";
import { sneakerPiece } from "@/lib/outfit-rules";
import { settleWeek } from "@/lib/rank-week";
import {
  comboKey,
  draftFromPlate,
  emptyFilterCopy,
  firstWeekLooks,
  lookbookPool,
  looksForHero,
  looksWithLabel,
  looksFromRows,
  realWeekLooks,
  unusedFromLooks,
  visibleHero,
} from "@/lib/lookbook";
import { NO_OUTFIT_NOTE } from "@/lib/dress";
import { ideaTitle } from "@/lib/look-collage";
import { selectBook } from "@/lib/lookbook-book";
import { bookCacheKey, clearAllBooks, clearFamily, getBook, putBook, readBook } from "@/lib/lookbook-book-cache";
import { lookbookCountLine, looksSavedLine, pageResolved, screenLookCount, weekShowsEmptyReason, weekShowsSkeletons } from "@/lib/lookbook-status";
import { seasonChipRow, seasonControlLabel, seasonFromWeather } from "@/lib/season";
import { paletteCss } from "@/lib/color";
import { cardTag, leadTop, lookTuckDecision, weekLeadPiece } from "@/lib/look";
import { tuckMark } from "@/lib/tuck";
import { useTuckHabits } from "@/lib/use-tuck-habits";
import { pieceLabel } from "@/lib/piece-label";
import { useAccount } from "@/lib/cloud/account";
import { EMPTY_DEVICE_COPY } from "@/lib/cloud/copy";
import { livePool } from "@/lib/rack";
import { advanceRotation, readRotation, ROTATION_KEY, writeRotation, type Rotation } from "@/lib/rotation";
import { daysIdle, slotOf } from "@/lib/style";
import { useCloset } from "@/lib/store";
import { useIdeaRows } from "@/lib/use-idea-rows";
import { writeStylistPage } from "@/lib/stylist-page";
import { emptyTaste } from "@/lib/taste";
import { isStyleFamily, OCCASIONS, occasionLabel, SEASONS, type Garment, type Look, type Season, type StyleFamily } from "@/lib/types";
import { cn, todayNY } from "@/lib/utils";

const NO_WAYS: Way[] = [];

function LookbookRoute() {
  const { look: focusLook } = Route.useSearch();
  return <LookbookPage focusLook={focusLook} />;
}

export const Route = createFileRoute("/lookbook")({
  component: LookbookRoute,
  validateSearch: (raw: Record<string, unknown>): { look?: string } => ({
    look: typeof raw.look === "string" ? raw.look : undefined,
  }),
});

function LookCardFace({
  look,
  pieces,
  onOpen,
  cardRef,
  named,
}: {
  look: Look;
  pieces: Garment[];
  onOpen: () => void;
  cardRef: (el: HTMLElement | null) => void;
  named: boolean;
}) {
  const tryOnKey = useTryOnCacheKey(look.id, pieces);
  const cachedSrc = useImageSrc(tryOnKey);
  const [onYou, setOnYou] = useState<"off" | "on" | "out">("off");

  const showOnYou = onYou === "on" || onYou === "out";
  return (
    <div
      ref={cardRef}
      className="look-card card-lift relative w-full"
      style={named ? { viewTransitionName: `look-${look.id}` } : undefined}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-label={ideaTitle(pieces)}
        className="block w-full text-left"
      >
        <LookCollage pieces={pieces} />
      </button>
      {showOnYou && cachedSrc ? (
        <OnYouCover
          src={cachedSrc}
          leaving={onYou === "out"}
          onHidden={() => setOnYou((v) => (v === "out" ? "off" : v))}
        />
      ) : null}
      {cachedSrc ? (
        <button
          type="button"
          aria-pressed={onYou === "on"}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOnYou((v) => {
              if (v !== "on") return "on";
              if (
                typeof window !== "undefined" &&
                window.matchMedia("(prefers-reduced-motion: reduce)").matches
              ) {
                return "off";
              }
              return "out";
            });
          }}
          className="absolute bottom-2 right-2 z-20 micro border border-hairline bg-paper px-2 py-1 text-ink"
        >
          On you
        </button>
      ) : null}
    </div>
  );
}

function pieceDots(pieces: Garment[]): { slot: string; color: string }[] {
  const slots: { slot: string; pick: (g: Garment) => boolean }[] = [
    {
      slot: "top",
      pick: (g) => {
        const s = slotOf(g);
        return s === "top" || s === "dress";
      },
    },
    { slot: "bottom", pick: (g) => slotOf(g) === "bottom" },
    { slot: "shoe", pick: (g) => slotOf(g) === "footwear" },
  ];
  const out: { slot: string; color: string }[] = [];
  for (const { slot, pick } of slots) {
    const color = pieces
      .find(pick)
      ?.colors.map((c) => c.trim())
      .find(Boolean);
    if (color) out.push({ slot, color });
  }
  return out;
}

function LookCard({
  look,
  pieces,
  highlight,
  index,
  onOpen,
  cardRef,
  wayTitle,
  occasionLabel,
  seasonLabel,
  note,
  warning,
  named,
  pool,
}: {
  look: Look;
  pieces: Garment[];
  highlight?: boolean;
  index: number;
  onOpen: () => void;
  cardRef: (el: HTMLElement | null) => void;
  wayTitle: string | null;
  occasionLabel: string;
  seasonLabel: string;
  note?: string | null;
  warning?: string | null;
  named: boolean;
  pool: Garment[];
}) {
  const dots = pieceDots(pieces);
  const habits = useTuckHabits();
  const tuckDecision = lookTuckDecision(pieces, look.occasion, habits);
  return (
    <li
      id={`look-${look.id}`}
      className={cn("look-enter", highlight && "outline outline-1 outline-ink")}
      style={{ "--i": Math.min(index, 8) } as React.CSSProperties}
    >
      <IdleMount
        index={index}
        always={12}
        placeholder={
          <button
            type="button"
            ref={cardRef}
            onClick={onOpen}
            aria-label={look.name}
            className="block w-full border border-hairline bg-paper p-[6%]"
          >
            <LookSkeleton caption={false} />
          </button>
        }
      >
        <LookCardFace
          look={look}
          pieces={pieces}
          onOpen={onOpen}
          cardRef={cardRef}
          named={named}
        />
      </IdleMount>
      <p className="mt-3 font-editorial text-[19px] leading-tight tracking-tight">{ideaTitle(pieces)}</p>
      <p className="mt-1 text-xs leading-snug text-ink-soft">
        {pieces.map((g) => pieceLabel(g, pool)).join(" · ")}
      </p>
      <TuckNote d={tuckDecision} lead={leadTop(pieces)} className="mt-1" />
      {dots.length > 0 && (
        <div className="mt-2 flex gap-1.5" aria-hidden="true">
          {dots.map((dot) => (
            <span
              key={dot.slot}
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: paletteCss(dot.color) }}
            />
          ))}
        </div>
      )}
      <p className="micro mt-2 text-ink-soft">{cardTag(wayTitle, occasionLabel, seasonLabel)}</p>
      {note && <p className="micro mt-1 text-ink-soft">{note}</p>}
      {warning && (
        <p className="micro mt-1 text-ink" data-weather-warned>
          {warning}
        </p>
      )}
      {lastResortNote(pieces) ? (
        <p className="micro mt-1 text-ink-soft" data-last-resort>
          {lastResortNote(pieces)}
        </p>
      ) : null}
      {pieces.length >= 2 ? (
        <TasteButtons className="mt-3" id={look.id} ids={look.garmentIds} source="lookbook" pieces={pieces} />
      ) : null}
    </li>
  );
}

export function LookbookPage({ focusLook }: { focusLook?: string } = {}) {
  const hydrated = useCloset((s) => s.hydrated);
  const habits = useTuckHabits();
  const account = useAccount();
  const garmentsAll = useCloset((s) => s.garments);
  const looksAll = useCloset((s) => s.looks);
  const ensureLookbook = useCloset((s) => s.ensureLookbook);
  const wearToday = useCloset((s) => s.wearToday);
  const outfitWith = useCloset((s) => s.outfitWith);
  const [play, setPlay] = useState(false);
  const [weekPulse, setWeekPulse] = useState(0);
  const [family, setFamily] = useState<StyleFamily>("streetwear");
  /* The selected family is the chapter. mapOccasion would turn it into weekday
     before the rows and the jacket gate. Saved looks keep their old ids. */
  const occasion: StyleFamily = family;
  const [seasonChip, setSeasonChip] = useState<"auto" | Season>("auto");
  const [color, setColor] = useState<string | null>(null);
  const [colorOpen, setColorOpen] = useState(false);
  const drop = useCloset((s) => s.drop);
  const journal = useCloset((s) => s.journal);
  const [openId, setOpenId] = useState<string | null>(null);
  const [dressed, setDressed] = useState<Look | null>(null);
  const [heroId, setHeroId] = useState<string | null>(null);
  const [heroLooks, setHeroLooks] = useState<Look[]>([]);
  const cardEls = useRef(new Map<string, HTMLElement>());
  const lastAnchor = useRef<HTMLElement | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  const garments = useMemo(() => livePool(garmentsAll), [garmentsAll]);
  const garmentsSeen = useRef(garments);
  useEffect(() => {
    if (garmentsSeen.current === garments) return;
    garmentsSeen.current = garments;
    clearAllBooks();
  }, [garments]);
  const taste = useCloset((s) => s.taste) ?? emptyTaste();
  const experiment = useExperiment();
  const wardrobe = useCurrentWardrobeMode();
  const byId = useMemo(() => {
    const m = new Map<string, Garment>();
    for (const g of garments) m.set(g.id, g);
    return m;
  }, [garments]);
  const book = useMemo(() => looksAll.filter((l) => l.lookbook), [looksAll]);
  const pool = lookbookPool(garments);
  const canBuild = womenswearOn(wardrobe)
    ? pool.some((g) => slotOf(g) === "footwear") &&
      ((pool.some((g) => slotOf(g) === "top" || slotOf(g) === "dress") && pool.some((g) => slotOf(g) === "bottom")) ||
        pool.some((g) => isOnePiece(g)))
    : ["top", "bottom", "footwear"].every((slot) =>
        pool.some((g) => slotOf(g) === slot || (slot === "top" && slotOf(g) === "dress")),
      );
  const gap = useMemo(() => rackLine(garments), [garments]);
  const chapterLabel = occasionLabel(family);
  const autoSeason = seasonFromWeather(drop?.weather?.f);
  const season: Season = seasonChip === "auto" ? autoSeason : seasonChip;
  /* The Auto chip always names what Auto resolves, so a tapped season never gets a twin. */
  const seasonShown = seasonControlLabel("auto", new Date(), drop?.weather?.f);
  const pageJacket = useMemo(() => pageJacketWeather(drop?.weather), [drop?.weather]);
  const pageWeather = pageJacket.weatherF;
  const pageConditions = pageJacket.conditions;
  const jacketRev = useSyncExternalStore(subscribeJacketDrafts, jacketDraftVersion, () => 0);
  /* Detector sections build after first paint; until then the section is empty, then the same rows land. */
  /* Re-dress bumps rowSalt; the rows rebuild in the worker, and the old
     rows stay on screen until the new ones land: the salt is not one of the readiness inputs. */
  const [rowSalt, setRowSalt] = useState(0);
  useEffect(() => {
    let cancel = false;
    void runInEngine({ kind: "warmCellBook", garments, season, weatherF: pageWeather, conditions: pageConditions })
      .then(() => {
        if (cancel) return;
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, [garments, season, pageWeather, pageConditions]);
  const seasonLabel =
    seasonChip === "auto"
      ? `Auto · ${SEASONS.find((s) => s.id === autoSeason)?.label ?? "Fall"}`
      : (SEASONS.find((s) => s.id === season)?.label ?? "Fall");
  const seasonName = SEASONS.find((s) => s.id === season)?.label ?? "Fall";
  const colorChips = useMemo(() => {
    const set = new Set<string>();
    for (const g of garments) for (const c of g.colors) if (c) set.add(c.toLowerCase());
    return [...set].sort();
  }, [garments]);
  const stampFor = useCallback(
    (look: { occasion?: string }) =>
      draftStamp({
        date: todayNY(),
        occasion: look.occasion || occasion,
        season,
        weather: drop?.weather,
      }),
    [occasion, season, drop?.weather],
  );
  const jacketCtxFor = useCallback(
    (occ: string) => ({
      occasion: occ,
      season,
      ...(pageWeather !== undefined ? { weatherF: pageWeather } : {}),
      measured: pageJacket.measured,
      ...(pageConditions?.highF !== undefined ? { highF: pageConditions.highF } : {}),
      ...(pageConditions?.wet !== undefined ? { wet: pageConditions.wet } : {}),
      ...(pageConditions?.windy !== undefined ? { windy: pageConditions.windy } : {}),
    }),
    [season, pageWeather, pageJacket.measured, pageConditions],
  );
  const piecesFor = (look: Look) => {
    const over = effectiveIds(look.garmentIds, stampFor(look), ownedIds, {
      closet: garments,
      ctx: jacketCtxFor(look.occasion || occasion),
    });
    const ids = over ?? look.garmentIds;
    return ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
  };
  const warningFor = (look: Look) => readJacketDraft(look.garmentIds, stampFor(look))?.warning ?? null;
  const projectCard = (look: Garment[]) => {
    const ids = look.map((g) => g.id);
    const stamp = stampFor({ occasion });
    const over = effectiveIds(ids, stamp, ownedIds, { closet: garments, ctx: jacketCtxFor(occasion) });
    const show = (over ?? ids).map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
    return { show, base: look, warning: readJacketDraft(ids, stamp)?.warning ?? null };
  };

  /* The vetoes and the explicit likes and dislikes are the taste inputs the rows read; the stored technique weights are never read. */
  const tasteKey = `${taste.vetoes.length}:${(taste.feedback ?? []).map((row) => `${row.source}:${row.id}:${row.signal}:${row.at}`).join(",")}`;
  const condKey = `${pageWeather ?? ""}:${pageConditions?.wet ?? ""}:${pageConditions?.windy ?? ""}:${pageConditions?.highF ?? ""}`;
  const filterKey = `${occasion}:${season}:${color ?? ""}:${garments.length}:${tasteKey}:${condKey}${experiment ? ":exp" : ""}${womenswearOn(wardrobe) ? `:${wardrobe}` : ""}`;
  const preview = useMemo(
    () =>
      firstWeekLooks(garments, occasion, {
        season,
        color,
        weather: drop?.weather ?? null,
      }),
    [garments, occasion, season, color, drop?.weather],
  );
  const [ranked, setRanked] = useState<{ key: string; looks: Look[] } | null>(null);
  const [shown, setShown] = useState<{ key: string; looks: Look[] } | null>(null);
  /* The Re-dress rotation (rotation.ts): one session queue for the week row and the rows, so
     every in-season piece gets a turn before anything repeats. Kept in sessionStorage, read
     once; nothing is written to the store. `stuck` is this filter's list of pieces no legal
     look can hold, which the rows skip and the dev console names. */
  const rotationRef = useRef<Rotation | null>(null);
  /* Each dress or row build bumps these so an older reply does not record. */
  const engineEpoch = useRef(0);
  const weekDone = useRef(0);
  const rowEpoch = useRef(0);
  const heldRows = useRef<{ ways: Way[]; shown: Way[]; book?: string[][]; baseBook?: string[][] }>({ ways: NO_WAYS, shown: NO_WAYS });
  const stuckRef = useRef<{ key: string; ids: Set<string> } | null>(null);
  const getRotation = useCallback((): Rotation => {
    if (rotationRef.current) return rotationRef.current;
    let raw: string | null = null;
    try {
      raw = window.sessionStorage.getItem(ROTATION_KEY);
    } catch {
      raw = null;
    }
    rotationRef.current = readRotation(raw);
    return rotationRef.current;
  }, []);
  const recordPage = useCallback(
    (page: readonly (readonly string[])[]) => {
      const stuck = stuckRef.current?.key === filterKey ? stuckRef.current.ids : undefined;
      const twins = twinGroups(garments);
      const { next } = advanceRotation(getRotation(), {
        page,
        closet: garments.map((g) => g.id),
        eligible: rotationEligible(garments, season, taste).map((g) => g.id),
        stuck,
        /* Look-alikes stored apart (four pairs of one sneaker, two records from one photo) are one turn of the cycle: the rows' groups, keyed by twinKey and photo hash, never by name. */
        alike: new Map(garments.map((g) => [g.id, twins.key(g)])),
      });
      rotationRef.current = next;
      try {
        window.sessionStorage.setItem(ROTATION_KEY, writeRotation(next));
      } catch {
        /* Memory only: the queue still lives for this page. */
      }
    },
    [filterKey, garments, season, taste, getRotation],
  );
  const stuckFor = useCallback(() => (stuckRef.current?.key === filterKey ? stuckRef.current.ids : undefined), [filterKey]);
  const cacheKey = bookCacheKey(filterKey, rowSalt);
  /* The week row: the front of the queue, dressed by the plain rules. Writes nothing.
     A chapter already dressed this session comes back from the cache and does not
     post dressWeek (worker or the inline fallback). */
  const dressWeek = useCallback((): Promise<Look[] | null> => {
    const cached = getBook(cacheKey);
    if (cached) {
      const stamp = ++engineEpoch.current;
      weekDone.current = stamp;
      stuckRef.current = { key: filterKey, ids: new Set(cached.unpairable) };
      return Promise.resolve(cached.week);
    }
    const stuck = stuckFor();
    const stamp = ++engineEpoch.current;
    return runInEngine<WeekJobResult>({
      kind: "dressWeek",
      garments,
      ctx: {
        occasion,
        season,
        color,
        weatherF: pageWeather,
        conditions: pageConditions,
        taste,
        rotation: getRotation(),
        stuck: stuck ? [...stuck] : undefined,
        cap: 8,
        pin: sittingPieceId(garments),
        ...(experiment ? { experiment: true as const } : {}),
        ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
      },
    }).then((built) => {
      if (stamp !== engineEpoch.current) return null;
      weekDone.current = stamp;
      stuckRef.current = { key: filterKey, ids: new Set(built.unpairable) };
      if (import.meta.env.DEV && built.unpairable.length) {
        console.debug(
          `[closet] Re-dress ${occasion}/${season}: ${built.unpairable.length} piece(s) no legal look here can hold`,
          built.unpairable,
        );
      }
      recordPage(built.looks);
      const rows = built.looks.map((ids) => ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)));
      return looksFromRows(rows, occasion, built.demoted);
    });
    // cacheKey follows filterKey. Leaving rowSalt out keeps Re-dress to one week dress.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [garments, occasion, season, color, pageWeather, pageConditions, taste, filterKey, getRotation, stuckFor, recordPage, byId]);
  useEffect(() => {
    let cancel = false;
    let timer = 0;
    void engineCacheReady().then(() => {
      if (cancel) return;
      timer = window.setTimeout(() => {
        if (cancel) return;
        void settleWeek(() => dressWeek()).then((next) => {
          if (!cancel) setRanked({ key: filterKey, looks: next ?? [] });
        });
      }, 0);
    });
    return () => {
      cancel = true;
      window.clearTimeout(timer);
    };
  }, [filterKey, dressWeek]);
  const rankedReady = ranked && ranked.key === filterKey ? ranked : null;
  const row =
    shown && shown.key === filterKey && shown.looks.length > 0
      ? shown.looks
      : rankedReady
        ? rankedReady.looks
        : preview.looks;
  const ownedIds = useMemo(() => new Set(byId.keys()), [byId]);
  const realRow = realWeekLooks(row, ownedIds);
  const noted = row.find((look) => look.needsPieces || look.gate);
  const weekReason = realRow.length
    ? null
    : noted?.gap || noted?.name || preview.reason || "Nothing in this closet is legal for this week.";
  /* No piece on more than two week cards: the engine's row, cards past the cap left off. */
  const weekRow = capScreenLooks(realRow);
  const cards = weekRow.map((look) => ({ look, why: look.gap ?? "" }));
  const visible = cards;
  /* "0 looks" is only a fact once the ranked row for these filters has come back. */
  const weekResolved = Boolean(rankedReady);
  /* The idea rows count the week row's pieces as already on screen (SCREEN_CAP across the page),
     and lift pieces the store has not put in front of the user lately. Nothing is written.
     They wait for the ranked week row, so a cold open builds them once, on the row the page keeps. */
  const weekKey = weekRow.map((look) => look.garmentIds.join(",")).join("|");
  const weekIds = useMemo(() => weekKey.split("|").flatMap((ids) => (ids ? ids.split(",") : [])), [weekKey]);
  /* Each week card's lead piece (weekLeadPiece: the stacked plate's first band, the top) leads
     that card; a piece leads one card a page, so no idea row card leads with any of them. */
  const leadIds = useMemo(
    () =>
      weekKey
        .split("|")
        .map((ids) => weekLeadPiece(ids.split(",").map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)))?.id)
        .filter((id): id is string => Boolean(id)),
    [weekKey, byId],
  );
  const suggested = useMemo(() => lastSuggested({ drop, journal, looks: looksAll }), [drop, journal, looksAll]);
  const chapterPieces = (weekLooks: Look[], ways: Way[], extra: readonly (readonly string[])[] = []): Garment[][] => {
    const seen = new Set<string>();
    const out: Garment[][] = [];
    const push = (pieces: Garment[]) => {
      if (!lookIsShown(pieces, wardrobe)) return;
      const key = pieces.map((g) => g.id).sort().join(".");
      if (seen.has(key)) return;
      seen.add(key);
      out.push(pieces);
    };
    for (const look of weekLooks) {
      if (look.gate || look.needsPieces) continue;
      push(piecesFor(look));
    }
    for (const card of renderedSectionLooks(ways, occasion)) {
      push(card.garmentIds.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)));
    }
    for (const ids of extra) {
      push(ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)));
    }
    return out;
  };
  const idea = useIdeaRows({
    ready: Boolean(rankedReady),
    inputs: [garments, occasion, season, color, pageWeather, pageConditions],
    deps: [rowSalt, weekIds, leadIds, suggested, getRotation, stuckFor, recordPage, tasteKey, wardrobe],
    build: () => {
      const cached = getBook(cacheKey);
      if (cached && weekDone.current === engineEpoch.current) {
        heldRows.current = {
          ways: cached.ways,
          shown: cached.shown,
          ...(cached.supply ? { book: cached.supply } : {}),
          ...(cached.baseSupply ? { baseBook: cached.baseSupply } : {}),
        };
        return heldRows.current;
      }
      if (weekDone.current !== engineEpoch.current) return heldRows.current;
      const pin = sittingPieceId(garments);
      const weekLooks = weekKey
        .split("|")
        .filter(Boolean)
        .map((ids) => ids.split(",").map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)));
      const stuck = stuckFor();
      const stamp = ++rowEpoch.current;
      const engineStamp = engineEpoch.current;
      return runInEngine<IdeaRowsResult>({
        kind: "ideaRows",
        garments,
        detect: { occasion, season, color, weatherF: pageWeather, conditions: pageConditions, salt: rowSalt },
        row: {
          occasion,
          season,
          color,
          weatherF: pageWeather,
          conditions: pageConditions,
          salt: rowSalt,
          onScreen: weekIds,
          leadIds,
          suggested: [...suggested.entries()],
          rotation: getRotation(),
          stuck: stuck ? [...stuck] : undefined,
          pin,
          shoePrior: {
            cards: weekLooks.length,
            sneakers: weekLooks.filter((look) => look.some((g) => sneakerPiece(g))).length,
          },
          seed: weekKey
            .split("|")
            .filter(Boolean)
            .map((ids) => ids.split(",")),
          taste,
          measured: pageJacket.measured,
          ...(experiment ? { experiment: true as const } : {}),
          ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
        },
      }).then((result) => {
        if (stamp !== rowEpoch.current || engineStamp !== engineEpoch.current || weekDone.current !== engineStamp) {
          return heldRows.current;
        }
        const rebound = result.shown.map((way) => ({
          ...way,
          pieces: way.pieces.map((g) => byId.get(g.id)).filter((g): g is Garment => Boolean(g)),
          looks: Object.fromEntries(
            Object.entries(way.looks).map(([key, lists]) => [
              key,
              (lists ?? []).map((look) => look.map((g) => byId.get(g.id)).filter((g): g is Garment => Boolean(g))),
            ]),
          ) as Way["looks"],
        }));
        const ways = result.ways.map((way) => ({
          ...way,
          pieces: way.pieces.map((g) => byId.get(g.id)).filter((g): g is Garment => Boolean(g)),
          looks: Object.fromEntries(
            Object.entries(way.looks).map(([key, lists]) => [
              key,
              (lists ?? []).map((look) => look.map((g) => byId.get(g.id)).filter((g): g is Garment => Boolean(g))),
            ]),
          ) as Way["looks"],
        }));
        recordPage(
          rebound.flatMap((way) => {
            const cards = (way.looks as Partial<Record<string, Garment[][]>>)[occasion] ?? [];
            return cards.map((look) => look.map((g) => g.id));
          }),
        );
        const next = { ways, shown: rebound, ...(result.book !== undefined ? { book: result.book } : {}), ...(result.baseBook !== undefined ? { baseBook: result.baseBook } : {}) };
        heldRows.current = next;
        /* result.book is bookSupply, already run inside the ideaRows job. */
        const supplyIds = result.book ?? [];
        const supplyLooks = supplyIds
          .map((ids) => ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)))
          .filter((look) => lookIsShown(look, wardrobe));
        const baseSupplyLooks = (result.baseBook ?? [])
          .map((ids) => ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)))
          .filter((look) => lookIsShown(look, wardrobe));
        const supply = chapterPieces(rankedReady?.looks ?? [], rebound, supplyIds);
        putBook(cacheKey, {
          week: rankedReady?.looks ?? [],
          ways,
          shown: rebound,
          supply: supplyIds,
          ...(result.baseBook !== undefined ? { baseSupply: result.baseBook } : {}),
          book: selectBook(supply, {
            season,
            weatherF: pageWeather,
            occasion,
            pool: garments,
            conditions: pageConditions,
            taste,
            max: 5,
            supply: supplyLooks,
            ...(experiment ? { experiment: true as const, baseSupply: baseSupplyLooks } : {}),
            ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
          }).looks.map((look) => look.map((g) => g.id)),
          unpairable: [...(stuckRef.current?.key === filterKey ? stuckRef.current.ids : [])],
        });
        return next;
      });
    },
  });
  /* Week-card house titles wait for the same rows, so render never builds the cell book. */
  const waysReady = idea.ready;
  const ways = idea.ways ?? NO_WAYS;
  /* The book's looks replace the section cards. The engine rows stay the seed. */
  const supplyLooks = useMemo(() => {
    if (!idea.book?.length) return null;
    const rows = idea.book
      .map((ids) => ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)))
      .filter((look) => lookIsShown(look, wardrobe));
    return looksFromRows(rows, occasion);
  }, [idea.book, byId, occasion, wardrobe]);
  const shownWays = supplyLooks ? NO_WAYS : (idea.shown ?? NO_WAYS);
  /* The count line, the skeletons and the empty reason wait for both the week row and the idea rows: never a partial number. */
  const countResolved = pageResolved({ week: weekResolved, ways: waysReady });

  const unused = useMemo(() => unusedFromLooks(garments, looksAll), [garments, looksAll]);
  const rack = useMemo(
    () => [...garments].sort((a, b) => daysIdle(b) - daysIdle(a) || a.id.localeCompare(b.id)),
    [garments],
  );
  const hero = heroId ? byId.get(heroId) ?? null : null;
  const heroShown = useMemo(() => {
    if (!hero) return [];
    return visibleHero(hero, heroLooks, garments, {
      occasion,
      season,
      house: "all",
      color,
      min: 3,
    });
  }, [hero, heroLooks, garments, occasion, season, color]);
  /* The cards the hero sheet draws: a look with three or more resolvable pieces. The heading counts these. */
  const heroDrawn = useMemo(
    () =>
      heroShown.filter((look) =>
        lookIsShown(
          look.garmentIds.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)),
          wardrobe,
        ),
      ),
    [heroShown, byId, wardrobe],
  );
  /* "Outfit with this" on a piece no occasion can dress: the note, not a silent no-op. */
  const [noOutfitFor, setNoOutfitFor] = useState<string | null>(null);

  const highlightId = focusLook ?? null;

  useEffect(() => {
    if (focusLook) setOpenId(focusLook);
  }, [focusLook]);

  useEffect(() => {
    setMoreOpen(false);
  }, [filterKey]);

  useEffect(() => {
    if (!hydrated || garments.length === 0) return;
    let cancelled = false;
    let stop = () => {};
    const run = () => useCloset.getState().ensureLookbook();
    void engineCacheReady().then(() => {
      if (cancelled) return;
      if (typeof requestIdleCallback === "function") {
        const id = requestIdleCallback(run, { timeout: 2500 });
        stop = () => cancelIdleCallback(id);
        return;
      }
      const t = window.setTimeout(run, 0);
      stop = () => window.clearTimeout(t);
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [hydrated, garments.length, ensureLookbook]);

  const openHero = (g: Garment, el?: HTMLElement | null) => {
    if (el) lastAnchor.current = el;
    setHeroId(g.id);
    setHeroLooks(looksForHero(g, garments));
  };

  const openPlate = (pieces: Garment[], plateOccasion: string, el: HTMLElement) => {
    lastAnchor.current = el;
    const look = draftFromPlate(pieces, plateOccasion);
    setDressed(look);
    setOpenId(look.id);
  };

  /* This week's reshuffle: the next turn of the rotation. Writes nothing to the store.
     Re-dress drops this family's cached chapter first, then dresses it again. */
  const reshuffleWeek = () => {
    clearFamily(occasion);
    void settleWeek(() => dressWeek()).then((next) => {
      const looks = next ?? [];
      setRanked({ key: filterKey, looks });
      if (looks.length) {
        setShown({ key: filterKey, looks });
        setWeekPulse((x) => x + 1);
      }
    });
  };

  /* One Re-dress: new rows (rowWays, idle) and a new week. Nothing is written anywhere. */
  const redress = () => {
    setRowSalt((n) => n + 1);
    reshuffleWeek();
  };

  const getAnchor = useCallback(() => lastAnchor.current, []);

  const getOpenCard = useCallback(() => {
    if (lastAnchor.current) return lastAnchor.current;
    return openId ? cardEls.current.get(openId) ?? null : null;
  }, [openId]);

  const drawn = supplyLooks ? supplyLooks.map((look) => ({ look, why: look.gap ?? "" })) : cards;
  const allOpenLooks = [...drawn.map((c) => c.look), ...heroShown, ...book, ...looksAll];
  const openLook =
    (dressed && dressed.id === openId ? dressed : null) ??
    looksAll.find((l) => l.id === openId) ??
    allOpenLooks.find((l) => l.id === openId) ??
    null;
  const openPieces = openLook ? piecesFor(openLook) : [];
  const sectionLooks = renderedSectionLooks(shownWays, occasion);
  const savedBook = readBook(cacheKey);
  const chapterLooks = useMemo(() => {
    if (!countResolved) return [];
    const supplyLooks = (idea.book ?? [])
      .map((ids) => ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)))
      .filter((look) => lookIsShown(look, wardrobe));
    const baseSupplyLooks = (idea.baseBook ?? [])
      .map((ids) => ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g)))
      .filter((look) => lookIsShown(look, wardrobe));
    const opts = {
      season,
      weatherF: pageWeather,
      occasion,
      pool: garments,
      conditions: pageConditions,
      taste,
      max: 5,
      supply: supplyLooks,
      ...(experiment ? { experiment: true as const, baseSupply: baseSupplyLooks } : {}),
      ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
    };
    if (savedBook) {
      const rebuilt: Garment[][] = [];
      for (const ids of savedBook.book) {
        const look = ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
        if (look.length !== ids.length) return selectBook(chapterPieces(weekRow, idea.shown ?? NO_WAYS, idea.book ?? []), opts).looks;
        rebuilt.push(look);
      }
      return rebuilt;
    }
    return selectBook(chapterPieces(weekRow, idea.shown ?? NO_WAYS, idea.book ?? []), opts).looks;
    // weekKey is the week row. chapterPieces reads that row when the key changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countResolved, savedBook, byId, weekKey, idea.shown, idea.book, idea.baseBook, season, pageWeather, occasion, garments, pageConditions, taste, jacketRev, experiment, wardrobe]);
  const chapterGate = weekRow.find((look) => look.gate)?.gate ?? null;
  /* The count line: the week cards that render (a card with under three pieces renders nothing)
     plus the idea-row cards, the same arrays the JSX draws from. */
  const shownCount = screenLookCount(
    drawn.map((card) => (card.look.gate || card.look.needsPieces ? [] : piecesFor(card.look))),
    sectionLooks,
  );
  const heroCards = hero && heroShown.length > 0 && !openLook ? realWeekLooks(heroShown, ownedIds) : [];
  const screenLooks = (() => {
    const seen = new Set<string>();
    const out: { id: string; garmentIds: string[] }[] = [];
    const add = (id: string, garmentIds: readonly string[]) => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      out.push({ id, garmentIds: [...garmentIds] });
    };
    const edited = (ids: readonly string[]) =>
      effectiveIds(ids, stampFor({ occasion }), ownedIds, { closet: garments, ctx: jacketCtxFor(occasion) }) ?? ids;
    for (const look of weekRow) add(look.id, edited(look.garmentIds));
    for (const look of supplyLooks ?? []) add(look.id, edited(look.garmentIds));
    for (const look of sectionLooks) add(look.id, edited(look.garmentIds));
    for (const look of heroCards) add(look.id, edited(look.garmentIds));
    if (!supplyLooks) return out;
    const onScreen = new Set(supplyLooks.map((look) => look.id));
    for (const look of heroCards) onScreen.add(look.id);
    return out.filter((look) => onScreen.has(look.id));
  })();
  const onScreenLookIds = screenLooks.map((look) => look.id);
  const screenKey = screenLooks.map((look) => `${look.id}=${look.garmentIds.join(",")}`).join("|");
  useEffect(() => {
    writeStylistPage({
      route: "lookbook",
      occasion: family,
      season,
      ...(color ? { color } : {}),
      ...(heroId ? { openGarmentId: heroId } : {}),
      onScreenLookIds,
      screenLooks,
      ...(pageWeather !== undefined ? { weatherF: pageWeather } : {}),
      ...(assistantConditions(pageJacket) ? { conditions: assistantConditions(pageJacket) } : {}),
    });
  }, [family, season, color, heroId, screenKey, pageWeather, pageConditions, pageJacket.measured, onScreenLookIds, screenLooks]);

  return (
    <div className="mx-auto max-w-6xl px-4 md:px-6 py-5 md:py-3 rise">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col md:flex-row md:items-baseline md:gap-3">
          <p className="micro text-ink-soft">Lookbook</p>
          <h1 className="mt-1 font-editorial text-4xl leading-none tracking-tight md:mt-0 md:text-[32px]">
            Lookbook
          </h1>
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          <CheckMyFitButton />
          <TailorCheckButton />
          <ExperimentSwitch />
          <button
            type="button"
            data-redress
            onClick={redress}
            className="inline-flex shrink-0 items-center gap-2 rounded-full border border-ink bg-ink px-4 py-1.5 text-[12px] font-medium text-paper md:px-5 md:text-[13px]"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Re-dress
          </button>
        </div>
      </div>
      <a href="/pack" className="mt-2 inline-flex micro text-ink-soft hover:text-ink md:hidden">
        Pack a trip
      </a>
      {(hydrated || gap) && (
        <div className="mt-1.5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {hydrated ? (
            <p className="text-sm text-ink-soft" data-look-count data-resolved={countResolved ? "1" : "0"}>
              {lookbookCountLine({
                resolved: countResolved,
                count: shownCount,
                chapter: chapterLabel,
                season: seasonLabel.replace(/^Auto · /, ""),
              })}
            </p>
          ) : null}
          {hydrated ? (
            <p className="text-sm text-ink-soft" data-saved-count>
              {looksSavedLine(looksAll.length)}
            </p>
          ) : null}
          {gap ? <p className="text-sm text-ink-soft">{gap}</p> : null}
        </div>
      )}
      <div className="z-20 -mx-4 mt-2 bg-paper px-4 py-1 md:sticky md:top-16 md:-mx-6 md:px-6">
        <p className="micro text-ink-soft md:sr-only">Context</p>
        <div className="mt-1 flex flex-col gap-2 md:mt-0 md:flex-row md:flex-wrap md:items-center">
        <div className="flex flex-wrap items-center gap-2 md:contents" data-chapter-row>
          {OCCASIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={family === o.id}
              onClick={() => {
                startTransition(() => setFamily(o.id));
              }}
              className={cn(
                "micro border px-3 py-1.5",
                family === o.id
                  ? "border-ink bg-ink text-paper"
                  : "border-hairline text-ink-soft",
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 md:contents" data-season-control>
          <button
            type="button"
            aria-pressed={seasonChip === "auto"}
            onClick={() => setSeasonChip("auto")}
            className={cn(
              "micro whitespace-nowrap border px-3 py-1.5",
              seasonChip === "auto" ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft",
            )}
          >
            {seasonShown}
          </button>
          {seasonChipRow(seasonChip, autoSeason).map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={seasonChip === s.id}
              onClick={() => setSeasonChip(s.id)}
              className={cn(
                "micro border px-3 py-1.5",
                seasonChip === s.id ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="relative" data-color-control>
          <button
            type="button"
            onClick={() => setColorOpen((v) => !v)}
            className={cn(
              "micro border px-3 py-1.5",
              color
                ? "border-ink bg-ink text-paper"
                : "border-hairline text-ink-soft",
            )}
          >
            Color
          </button>
          {colorOpen && (
            <div className="absolute left-0 top-full z-20 mt-1 flex flex-wrap gap-1 border border-hairline bg-paper p-2 shadow-sm w-48">
              <button
                type="button"
                className="micro px-2 py-1 text-ink-soft"
                onClick={() => {
                  setColor(null);
                  setColorOpen(false);
                }}
              >
                Any
              </button>
              {colorChips.map((c) => (
                <button
                  key={c}
                  type="button"
                  title={c}
                  onClick={() => {
                    setColor((cur) => (cur === c ? null : c));
                    setColorOpen(false);
                  }}
                  className={cn(
                    "size-6 shrink-0 border",
                    color === c ? "border-ink" : "border-hairline",
                  )}
                  style={{ backgroundColor: paletteCss(c) }}
                  aria-label={c}
                />
              ))}
            </div>
          )}
        </div>
        </div>
      </div>
      {hydrated && garments.length > 0 && canBuild ? (
        <BookView
          family={family}
          seasonLabel={seasonName}
          weatherF={pageWeather}
          measured={pageJacket.measured}
          conditions={pageConditions}
          looks={countResolved ? chapterLooks : []}
          ready={countResolved}
          weekReason={weekReason}
          gate={chapterGate}
          pool={garments}
          onOpen={(pieces, el) => openPlate(pieces, occasion, el)}
          onNext={(next) => {
            startTransition(() => setFamily(next));
            window.scrollTo({ top: 0 });
          }}
          onGate={(nextOccasion, nextSeason) => {
            const sea = nextSeason as Season;
            if (isStyleFamily(nextOccasion)) setFamily(nextOccasion);
            if (SEASONS.some((s) => s.id === sea)) setSeasonChip(sea);
          }}
        />
      ) : null}
      <div className="mt-6 flex flex-wrap gap-3">
      <button
        type="button"
        onClick={() => setPlay((v) => !v)}
        className="inline-flex h-11 items-center bg-accent px-4 text-sm text-paper"
      >
        {play ? "Close builder" : "Suggest"}
      </button>
      </div>
      {play && (
        <div className="mt-4">
          <LookBuilder
            onClose={() => setPlay(false)}
            heading="Suggest"
            occasion={occasion}
            season={season}
          />
        </div>
      )}

      {!hydrated ? (
        <section className="mt-10" aria-busy="true">
          <p className="micro text-ink-soft">This week</p>
          <ul data-week-skeleton className="mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {[0, 1, 2].map((i) => (
              <li key={i}>
                <LookSkeleton index={i} />
              </li>
            ))}
          </ul>
        </section>
      ) : garments.length === 0 ? (
        <div className="mt-10 border border-hairline bg-card px-4 py-5">
          <p className="text-sm text-ink-soft">
            {account.user
              ? "Lookbook is this closet. Add pieces on Add — don’t re-upload here."
              : EMPTY_DEVICE_COPY}
          </p>
          <Link
            to="/add"
            className="mt-4 inline-flex h-11 items-center bg-accent px-4 text-sm text-paper"
          >
            Add a piece
          </Link>
        </div>
      ) : !canBuild ? (
        <div className="mt-10 border border-hairline bg-card px-4 py-5">
          <p className="text-sm text-ink-soft">
            Need a top, a bottom, and shoes.
          </p>
          <Link
            to="/add"
            className="mt-4 inline-flex h-11 items-center bg-accent px-4 text-sm text-paper"
          >
            Add a piece
          </Link>
        </div>
      ) : (
        <>
      {countResolved ? (
        <button
          type="button"
          data-more-looks
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((open) => !open)}
          className="micro mt-10 border border-hairline px-3 py-2 text-ink"
        >
          {moreOpen ? "Hide more looks" : `More looks (${shownCount})`}
        </button>
      ) : null}
      {moreOpen ? (
        <>
      {!waysReady ? (
        <div data-detectors-loading className="mt-8">
          <p className="micro text-ink-soft">Finding your looks…</p>
          <RackSkeleton />
        </div>
      ) : (
        <DetectorSections
          garments={garments}
          ways={shownWays}
          occasion={occasion}
          chapterLabel={chapterLabel}
          season={season}
          color={color}
          onOpen={openPlate}
          project={projectCard}
        />
      )}
      <section className="mt-10">
        <p className="micro text-ink-soft">This week</p>
        {colorOpen && !color ? (
          <p className="mt-3 text-sm text-ink-soft">Pick a colour.</p>
        ) : weekShowsSkeletons({ resolved: countResolved, shown: drawn.length }) ? (
          <ul data-week-skeleton aria-busy="true" className="mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-8">
            {[0, 1, 2].map((i) => (
              <li key={i}>
                <LookSkeleton index={i} />
              </li>
            ))}
          </ul>
        ) : weekShowsEmptyReason({ resolved: countResolved, shown: drawn.length }) ? (
          <p className="mt-3 text-sm text-ink-soft" data-week-reason>
            {weekReason ||
              emptyFilterCopy(
                chapterLabel,
                seasonLabel,
                seasonChip,
                "all",
                color,
                canBuild,
              ) ||
              "Need a top, a bottom, and shoes."}
          </p>
        ) : (
          <ul
            key={weekPulse}
            className={cn(
              "look-swipe mt-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-8",
              weekPulse > 0 && "week-crossfade",
            )}
          >
            {drawn.map((card, i) => {
              const look = card.look;
              if (look.gate || look.needsPieces) {
                const gate = look.gate;
                return (
                  <li key={look.id} id={`look-${look.id}`}>
                    <div className="border border-hairline bg-paper px-4 py-6">
                      <p className="text-sm text-ink">{gate?.text ?? look.gap ?? look.name}</p>
                      {gate ? (
                        <button
                          type="button"
                          className="micro mt-4 border border-hairline px-3 py-2 text-ink"
                          onClick={() => {
                            const nextSea = gate.season as Season;
                            if (isStyleFamily(gate.occasion)) setFamily(gate.occasion);
                            if (SEASONS.some((s) => s.id === nextSea)) setSeasonChip(nextSea);
                          }}
                        >
                          {`Switch to ${occasionLabel(gate.occasion)} · ${gate.season}`}
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              }
              const pieces = piecesFor(look);
              if (!lookIsShown(pieces, wardrobe)) return null;
              return (
                <LookCard
                  key={look.id}
                  look={look}
                  pieces={pieces}
                  index={i}
                  wayTitle={
                    waysReady
                      ? detectorTitle(pieces, { occasion, season, color, pool: garments, weatherF: pageWeather, ways })
                      : null
                  }
                  occasionLabel={chapterLabel}
                  seasonLabel={seasonName}
                  note={card.why}
                  warning={warningFor(look)}
                  pool={garments}
                  named={openId === look.id}
                  highlight={highlightId === look.id}
                  onOpen={() => {
                    lastAnchor.current = cardEls.current.get(look.id) ?? null;
                    setOpenId(look.id);
                  }}
                  cardRef={(el) => {
                    if (el) cardEls.current.set(look.id, el);
                    else cardEls.current.delete(look.id);
                  }}
                />
              );
            })}
          </ul>
        )}
      </section>

      <section className="mt-12">
        {unused.length > 0 && (
          <>
            <p className="mt-2 micro text-ink-soft">Not in a look yet</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {unused.map((g) => (
                <span key={g.id} className="inline-flex items-center gap-1 border border-hairline">
                  <button
                    type="button"
                    onClick={(e) => openHero(g, e.currentTarget)}
                    className="micro px-3 py-2 text-ink hover:text-ink"
                  >
                    {pieceLabel(g, garments)}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const look = outfitWith([g.id], occasion);
                      if (!look) {
                        setNoOutfitFor(g.id);
                        return;
                      }
                      setNoOutfitFor(null);
                      setDressed(look);
                      setOpenId(look.id);
                    }}
                    className="micro border-l border-hairline px-3 py-2 text-ink-soft hover:text-ink"
                  >
                    Outfit with this
                  </button>
                </span>
              ))}
            </div>
            {noOutfitFor && unused.some((g) => g.id === noOutfitFor) ? (
              <p data-outfit-note className="mt-3 text-sm text-ink-soft">
                {NO_OUTFIT_NOTE}
              </p>
            ) : null}
          </>
        )}
      </section>
        </>
      ) : null}

      <section className="mt-12 pt-8 border-t border-hairline">
        <p className="micro text-ink-soft">The rack</p>
        <ul className="mt-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 md:gap-6">
          {rack.map((g) => (
            <li key={g.id}>
              <GarmentTile garment={g} onClick={(e) => openHero(g, e.currentTarget)} />
            </li>
          ))}
        </ul>
      </section>

      {hero && heroShown.length > 0 && !openLook && (
        <Overlay onClose={() => setHeroId(null)} getAnchor={getAnchor} zClass="z-[55]">
          <div className="p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <p className="font-editorial text-2xl tracking-tight" data-hero-heading>
                {looksWithLabel(heroDrawn.length, pieceLabel(hero, garments))}
              </p>
              <button
                type="button"
                className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong"
                onClick={() =>
                  setHeroLooks(
                    looksForHero(hero, garments, {
                      seen: heroLooks.map((l) => comboKey(l.garmentIds)),
                    }),
                  )
                }
              >
                Shuffle
              </button>
            </div>
            <ul className="mt-4 grid grid-cols-2 gap-3">
              {heroDrawn.map((look) => {
                const pieces = piecesFor(look);
                const d = lookTuckDecision(pieces, look.occasion, habits);
                const mark = tuckMark(d, leadTop(pieces));
                return (
                  <li key={look.id}>
                    <button
                      type="button"
                      className="block w-full text-left"
                      onClick={() => setOpenId(look.id)}
                    >
                      <LookKit pieces={pieces} className="pointer-events-none aspect-[4/5]" />
                      <p className="mt-2 text-sm">{ideaTitle(pieces)}</p>
                      <p className="micro text-ink-soft">
                        {occasionLabel(look.occasion)}
                        {mark ? ` · ${mark}` : ""}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
            <button
              type="button"
              onClick={() => setHeroId(null)}
              className="micro mt-4 text-ink-soft hover:text-ink"
            >
              Close
            </button>
          </div>
        </Overlay>
      )}
      {openLook && openPieces.length >= 2 && (
        <LookSheet
          look={openLook}
          pieces={openPieces}
          draftBaseIds={openLook.garmentIds}
          draftStamp={stampFor(openLook)}
          jacketCtx={{
            occasion: openLook.occasion || occasion,
            season,
            weatherF: pageWeather,
            measured: pageJacket.measured,
            highF: pageConditions?.highF,
            wet: pageConditions?.wet,
            windy: pageConditions?.windy,
          }}
          book={book}
          closet={garments}
          initialLocked={openLook.lookbook === false ? drop?.lockedIds : undefined}
          getCard={getOpenCard}
          onClose={() => setOpenId(null)}
          onWear={(ids) => {
            wearToday(ids);
            setOpenId(null);
            setDressed(null);
          }}
          onOpenLook={(next) => {
            setDressed(next);
            setOpenId(next.id);
          }}
        />
      )}
        </>
      )}
    </div>
  );
}
