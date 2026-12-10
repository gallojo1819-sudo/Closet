import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { GarmentImg } from "@/components/closet/gimg";
import { LookCollage } from "@/components/closet/look-collage";
import { TuckNote } from "@/components/closet/tuck-note";
import { LookBuilder } from "@/components/closet/look-builder";
import { LookSheet } from "@/components/closet/look-sheet";
import { OnMePanel } from "@/components/closet/on-me";
import { WearButton } from "@/components/closet/wear-button";
import { Button } from "@/components/ui/button";
import { alternatives, dropNote, kitCells, leadTop, lookTuckDecision, unwornLine } from "@/lib/look";
import { pieceLabel } from "@/lib/piece-label";
import { isFakeName } from "@/lib/rack";
import { todayLookIds, todayLookPieces } from "@/lib/today-look";
import { editJacket } from "@/lib/jacket-edit";
import { countsAsOuter } from "@/lib/stylist/jackets";
import {
  draftStamp,
  jacketDraftVersion,
  readJacketDraft,
  rememberJacketDraft,
  subscribeJacketDrafts,
} from "@/lib/jacket-draft";
import { assistantConditions, pageJacketWeather } from "@/lib/jacket-weather";
import { todaySeasonBucket } from "@/lib/today-season";
import { rackCanDress, weekStripDays } from "@/lib/lookbook";
import { engineCacheReady } from "@/lib/engine-cache";
import { seasonChipRow, seasonControlLabel, seasonFromWeather, weatherForSeason } from "@/lib/season";
import { useAccount } from "@/lib/cloud/account";
import { EMPTY_DEVICE_COPY } from "@/lib/cloud/copy";
import { livePool } from "@/lib/rack";
import { avoidedUniformLine, lastWornDays, todayOccasion } from "@/lib/style";
import { emptyTaste, leftOffLine } from "@/lib/taste";
import { todaySuggestions } from "@/lib/today-suggest";
import { useCloset } from "@/lib/store";
import { useTuckHabits } from "@/lib/use-tuck-habits";
import { writeStylistPage } from "@/lib/stylist-page";
import { useIsClient } from "@/lib/use-client";
import { isStyleFamily, OCCASIONS, type Garment, type Look, type Season, type StyleFamily } from "@/lib/types";
import { cn, formatLongDate, lastDays, todayNY, weekdayLetter } from "@/lib/utils";

export const Route = createFileRoute("/")({ component: Today });

function Today() {
  const garmentsAll = useCloset((s) => s.garments);
  const garments = useMemo(() => livePool(garmentsAll), [garmentsAll]);
  const drop = useCloset((s) => s.drop);
  const journal = useCloset((s) => s.journal);
  const rerollDropAsync = useCloset((s) => s.rerollDropAsync);
  const swapDropPiece = useCloset((s) => s.swapDropPiece);
  const toggleLock = useCloset((s) => s.toggleLock);
  const removeDropPiece = useCloset((s) => s.removeDropPiece);
  const wearToday = useCloset((s) => s.wearToday);
  const skipDrop = useCloset((s) => s.skipDrop);
  const saveLook = useCloset((s) => s.saveLook);
  const setDrop = useCloset((s) => s.setDrop);
  const outfitWith = useCloset((s) => s.outfitWith);
  const looksAll = useCloset((s) => s.looks);
  const thisWeek = useCloset((s) => s.thisWeek);
  const taste = useCloset((s) => s.taste) ?? emptyTaste();
  const habits = useTuckHabits();
  const hydrated = useCloset((s) => s.hydrated);
  const account = useAccount();
  const [view, setView] = useState<"paper" | "me">("paper");
  const [pick, setPick] = useState<string | null>(null);
  const [play, setPlay] = useState(false);
  const [dressed, setDressed] = useState<Look | null>(null);
  const [landing, setLanding] = useState(false);
  const [familyPick, setFamilyPick] = useState<StyleFamily | null>(null);
  const [seasonChip, setSeasonChip] = useState<"auto" | Season>("auto");
  /* The date is the reader's, so the server leaves it blank rather than guess a time zone. */
  const isClient = useIsClient();
  const dateLine = isClient ? formatLongDate() : "";

  const ownedCount = garments.filter((g) => !g.archived).length;
  /* The daily pick lands from AppShell (use-daily-pick.ts) on every page; the page only reads it. */

  useEffect(() => {
    if (!hydrated || ownedCount === 0) return;
    let cancelled = false;
    let stop = () => {};
    const run = () => {
      if (cancelled) return;
      const s = useCloset.getState();
      if (s.thisWeek.length >= 3 || !rackCanDress(s.garments)) return;
      const season = seasonFromWeather(s.drop?.weather?.f);
      s.fillThisWeek(season);
    };
    /* Saved engine results first, so a repeat open reads the row instead of rebuilding it. */
    void engineCacheReady().then(() => {
      if (cancelled) return;
      if (typeof requestIdleCallback === "function") {
        const id = requestIdleCallback(run, { timeout: 1500 });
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
  }, [hydrated, ownedCount]);

  const weather = drop?.weather;
  const waiting = useMemo(
    () => garments.filter((g) => !g.archived && (lastWornDays(g) ?? -1) >= 30),
    [garments],
  );
  const sample = garments.some((g) => g.demo);
  const dropSeason = seasonFromWeather(weather?.f);
  const avoided = useMemo(
    () =>
      drop
        ? avoidedUniformLine(journal, drop.garmentIds, garments)
        : null,
    [journal, drop, garments],
  );
  const atlasLine = useMemo(() => {
    if (!drop) return { left: null as string | null };
    const skip = journal.find((j) => j.verdict === "skipped");
    const skipped = (skip?.garmentIds ?? [])
      .map((id) => garments.find((g) => g.id === id))
      .filter((g): g is Garment => Boolean(g));
    const next = drop.garmentIds
      .map((id) => garments.find((g) => g.id === id))
      .filter((g): g is Garment => Boolean(g));
    return { left: leftOffLine({ skipped, next, taste }) };
  }, [journal, drop, garments, taste]);
  const today = todayNY();
  const weekCells = useMemo(
    () =>
      weekStripDays({
        days: lastDays(7, today),
        today,
        drop,
        journal,
        thisWeek,
        garments,
      }),
    [today, drop, journal, thisWeek, garments],
  );
  /* The one selector the stylist dock and answerTodayAsk read too (today-look.ts): the drop
     dated today, else the daily pick itself under today's frozen bucket, the same look the
     effect writes when it lands. */
  const todaySeason = todaySeasonBucket(weather?.f, today);
  const draftVersion = useSyncExternalStore(subscribeJacketDrafts, jacketDraftVersion, () => 0);
  const shown = useMemo(() => {
    void draftVersion;
    return todayLookPieces({ drop, journal, thisWeek, garments, taste, season: todaySeason }, today);
  }, [drop, journal, thisWeek, garments, taste, todaySeason, today, draftVersion]);
  const baseIds = useMemo(
    () => todayLookIds({ drop, journal, thisWeek, garments, taste, season: todaySeason }, today),
    [drop, journal, thisWeek, garments, taste, todaySeason, today],
  );
  const jacketPage = useMemo(() => pageJacketWeather(weather), [weather]);
  const resting = useMemo(
    () => unwornLine(garments, shown.map((g) => g.id)),
    [garments, shown],
  );
  const occasion = todayOccasion(drop);
  /* The chip lights from the family stored on today's drop. A tap that the
     draw cannot dress still lights, in component state only, so an old
     occasion is never shown as a family. */
  const storedFamily = drop?.date === today && isStyleFamily(drop.occasion) ? drop.occasion : null;
  /* The tap lights at once. The stored family shows once a pick has landed and the tap state is clear. */
  const family = familyPick ?? storedFamily;
  const weatherEmpty =
    family != null &&
    drop?.date === today &&
    drop.occasion === family &&
    drop.lockNote === `No ${family} look for this weather today`;
  const cardPieces = useMemo(() => (weatherEmpty ? [] : shown), [weatherEmpty, shown]);
  const lookName =
    cardPieces.length === 0
      ? "Nothing on the rack"
      : cardPieces.length === 1
        ? pieceLabel(cardPieces[0]!, garments)
        : `${pieceLabel(cardPieces[0]!, garments)} · ${pieceLabel(cardPieces[1]!, garments)}`;
  const jacketStamp = draftStamp({ date: today, occasion, season: todaySeason, weather });
  const jacketDraft = readJacketDraft(baseIds, jacketStamp);
  const runJacket = (action: "off" | "on" | "next") => {
    const result = editJacket({
      ids: shown.map((g) => g.id),
      closet: garments,
      action,
      ctx: {
        occasion,
        season: todaySeason,
        weatherF: jacketPage.weatherF,
        measured: jacketPage.measured,
        highF: jacketPage.conditions?.highF,
        wet: jacketPage.conditions?.wet,
        windy: jacketPage.conditions?.windy,
        lockedIds: drop?.lockedIds,
        taste,
      },
      lastJacketId: jacketDraft?.lastJacketId,
    });
    rememberJacketDraft({
      baseIds,
      ids: result.ids,
      stamp: jacketStamp,
      accountId: "",
      off: result.off,
      jacketId: result.jacketId,
      lastJacketId: result.lastJacketId,
      weatherWarned: result.weatherWarned,
      warning: result.warning,
      note: result.note,
      outdoorsValid: result.outdoorsValid,
    });
  };
  const todayTuck = lookTuckDecision(shown, occasion, habits);
  const note = dropNote(shown, weather, occasion, drop?.moment, undefined, dropSeason);
  const done = drop?.worn || drop?.verdict === "worn";
  /* Suggest: up to three drawn alternates (today-suggest.ts), built only while the block is open. */
  const shownKey = shown.map((g) => g.id).join(",");
  const suggest = useMemo(() => {
    if (!play) return null;
    return todaySuggestions(
      { garments, journal, drop, taste },
      { todayIds: shownKey ? shownKey.split(",") : [], occasion, season: todaySeason, today },
    );
  }, [play, garments, journal, drop, taste, shownKey, occasion, todaySeason, today]);
  const picked = shown.find((g) => g.id === pick) ?? null;
  const swapBlocked = (g: Garment) => {
    if (countsAsOuter(g)) return done || (drop?.lockedIds ?? []).includes(g.id);
    return (
      !alternatives(garments, g, shown.map((p) => p.id)).length ||
      done ||
      (drop?.lockedIds ?? []).includes(g.id) ||
      !drop?.garmentIds?.includes(g.id)
    );
  };
  const swapOn = (g: Garment) => {
    if (countsAsOuter(g)) {
      runJacket("next");
      return;
    }
    const i = drop?.garmentIds.indexOf(g.id) ?? -1;
    swapDropPiece(g.id);
    const next = i >= 0 ? useCloset.getState().drop?.garmentIds[i] : undefined;
    setPick((cur) => (cur === g.id ? (next ?? null) : cur));
  };
  const matched = drop ? weekCells.find((cell) => cell.iso === drop.date) : undefined;
  const onScreenLookIds = matched?.look ? [matched.look.id] : [];
  const pageWeather = jacketPage.weatherF;
  useEffect(() => {
    writeStylistPage({
      route: "today",
      occasion: family ?? occasion,
      ...(drop ? { season: dropSeason } : {}),
      onScreenLookIds,
      screenLooks:
        cardPieces.length >= 2
          ? [{ id: matched?.look?.id ?? `today-${today}`, garmentIds: cardPieces.map((g) => g.id) }]
          : [],
      ...(pageWeather !== undefined ? { weatherF: pageWeather } : {}),
      ...(assistantConditions(jacketPage) ? { conditions: assistantConditions(jacketPage) } : {}),
    });
  }, [drop, dropSeason, matched, occasion, family, onScreenLookIds, pageWeather, jacketPage, cardPieces, today]);

  const setFamily = (next: StyleFamily) => {
    setFamilyPick(next);
    setSeasonChip("auto");
    void rerollDropAsync(weather, next, drop?.garmentIds);
  };
  const askSeason = (next: "auto" | Season) => {
    if (!family) return;
    setSeasonChip(next);
    if (next === "auto") {
      void rerollDropAsync(weather, family, drop?.garmentIds);
      return;
    }
    const bucket = weatherForSeason(next);
    void rerollDropAsync(
      { f: bucket.f, label: bucket.label, code: bucket.code, measured: true, highF: bucket.f },
      family,
      drop?.garmentIds,
      undefined,
      undefined,
      next,
    );
  };

  const owned = garments.filter((g) => !g.archived);

  if (owned.length === 0) {
    return (
      <div className="mx-auto max-w-2xl px-4 md:px-6 py-8 md:py-16 rise">
        <p className="micro text-ink-soft">Your closet</p>
        <h1 className="mt-2 font-editorial text-4xl md:text-6xl tracking-tight">
          {dateLine}
          <span className="italic text-accent"> — empty until you photograph it.</span>
        </h1>
        <p className="mt-4 text-ink-soft">
          {weather ? (
            <>
              New York · {weather.f}° · {weather.label}. The drop starts when the
              first real piece is on paper.
            </>
          ) : (
            "New York. Photograph what you own. We keep that picture."
          )}
        </p>
        {hydrated && !account.user && (
          <p className="mt-3 text-sm text-ink-soft">{EMPTY_DEVICE_COPY}</p>
        )}
        <div className="mt-10 flex flex-wrap gap-3">
          <Link
            to="/add"
            className="inline-flex h-11 items-center bg-accent px-4 text-sm text-paper"
          >
            Photograph the first piece
          </Link>
        </div>
        <ol className="mt-12 space-y-4 text-sm text-ink-soft">
          <li>Cream sheet. One garment. Phone from above.</li>
          <li>Keep my photo — never a generated stand-in.</li>
          <li>Wear / Skip / Swap dresses from what you actually own.</li>
        </ol>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 md:px-6 py-8 md:py-12 rise">
      <p className="micro text-ink-soft">The daily drop</p>
      <h1 className="mt-2 font-editorial text-4xl md:text-6xl tracking-tight">
        {dateLine}
        <span className="italic text-accent"> — one look. Wear it.</span>
      </h1>
      <p className="mt-4 text-ink-soft">
        {weather ? (
          <>
            New York · {weather.f}° · {weather.label}
            {drop?.moment ? ` · ${drop.moment}` : ""}
          </>
        ) : (
          "New York"
        )}
        {waiting.length > 0
          ? ` · ${waiting.length} sitting idle`
          : sample
            ? " · sample wardrobe until you photograph yours"
            : null}
      </p>

      <div className="mt-6 flex flex-wrap gap-2" data-family-row>
        {OCCASIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={family === o.id}
            onClick={() => setFamily(o.id)}
            className={cn(
              "micro border px-3 py-2",
              family === o.id
                ? "border-ink bg-ink text-paper"
                : "border-hairline text-ink-soft",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>

      <ol className="mt-8 grid grid-cols-7 gap-1">
        {weekCells.map((cell) => {
          const look = cell.look;
          const resolved = look
            ? look.garmentIds
                .map((id) => garments.find((g) => g.id === id))
                .filter((g): g is Garment => Boolean(g))
            : [];
          const bands = kitCells(resolved);
          const plates = bands.length >= 2 ? bands : resolved;
          const isToday = cell.iso === today;
          return (
            <li
              key={cell.iso}
              className={cn(
                "border aspect-square flex flex-col items-center justify-center gap-1",
                isToday ? "border-ink" : "border-hairline",
              )}
            >
              <span className="micro text-ink-soft">{weekdayLetter(cell.iso)}</span>
              {plates.length >= 2 ? (
                <div className="grid grid-cols-2 size-10">
                  {plates.map((g) => (
                    <GarmentImg
                      key={g.id}
                      garment={g}
                      alt=""
                      nudge={false}
                      eager
                      className="size-5 object-contain"
                    />
                  ))}
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>

      <div className="mt-10 grid md:grid-cols-[1fr_0.95fr] gap-10 items-start">
        <div>
          {cardPieces.length > 0 && (
            <div className="mb-3 flex gap-2">
              {(
                [
                  { id: "paper", label: "On paper" },
                  { id: "me", label: "On me" },
                ] as const
              ).map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setView(v.id);
                    setPick(null);
                  }}
                  className={cn(
                    "micro border px-3 py-2",
                    view === v.id
                      ? "border-ink bg-ink text-paper"
                      : "border-hairline text-ink-soft",
                  )}
                >
                  {v.label}
                </button>
              ))}
            </div>
          )}
          {view === "me" && cardPieces.length > 0 ? (
            <OnMePanel
              pieces={cardPieces}
              occasion={occasion}
              onUsePaper={() => setView("paper")}
            />
          ) : (
            <div className={cn("look-landing", landing && "is-landing")} data-today-look>
            <LookCollage
              size="today"
              pieces={cardPieces}
              activeId={picked?.id ?? null}
              onPick={setPick}
              caption={
                picked ? (
                  <div className="flex items-center justify-between gap-2 border border-hairline bg-paper px-3 py-2">
                    <p className="min-w-0 truncate text-sm">{pieceLabel(picked, garments)}</p>
                    <button
                      type="button"
                      disabled={swapBlocked(picked)}
                      onClick={() => swapOn(picked)}
                      className="micro text-ink-soft hover:text-ink disabled:opacity-30"
                    >
                      Swap
                    </button>
                  </div>
                ) : null
              }
            />
            </div>
          )}
        </div>
        <div className="space-y-6">
          <div>
            <p className="micro text-ink-soft">Today’s look</p>
            <h2 className="mt-1 font-editorial text-3xl tracking-tight">{lookName}</h2>
            <TuckNote d={todayTuck} lead={leadTop(shown)} className="mt-1" />
            <p className="mt-3 text-sm text-ink-soft leading-relaxed">{note}</p>
            {weatherEmpty ? (
              <div data-family-weather-empty className="mt-4 space-y-3">
                <p className="text-sm text-ink">No {family} look for this weather today</p>
                <div className="flex flex-wrap items-center gap-2" data-season-control>
                  <button
                    type="button"
                    aria-pressed={seasonChip === "auto"}
                    onClick={() => askSeason("auto")}
                    className={cn(
                      "micro whitespace-nowrap border px-3 py-2",
                      seasonChip === "auto" ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft",
                    )}
                  >
                    {seasonControlLabel("auto", new Date(), weather?.f)}
                  </button>
                  {seasonChipRow(seasonChip, seasonFromWeather(weather?.f)).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={seasonChip === s.id}
                      onClick={() => askSeason(s.id)}
                      className={cn(
                        "micro border px-3 py-2",
                        seasonChip === s.id ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft",
                      )}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {jacketDraft?.warning ? (
              <p className="mt-2 text-sm text-ink" data-weather-warned>
                {jacketDraft.warning}
              </p>
            ) : null}
            {jacketDraft?.note ? <p className="mt-1 text-sm text-ink-soft">{jacketDraft.note}</p> : null}
            {drop?.lockNote && !weatherEmpty && (
              <p className="mt-2 text-sm text-ink-soft">{drop.lockNote}</p>
            )}
            {atlasLine.left && (
              <p className="mt-2 text-sm text-ink-soft">{atlasLine.left}</p>
            )}
            {avoided && (
              <p className="mt-2 text-sm text-ink-soft">{avoided}</p>
            )}
          </div>
          <ol className="space-y-3">
            {cardPieces.map((g) => {
              const wornAgo = lastWornDays(g);
              const locked = (drop?.lockedIds ?? []).includes(g.id);
              return (
                <li
                  key={g.id}
                  data-piece-row={g.id}
                  className={cn(
                    "flex items-center gap-3 border-b border-hairline pb-3",
                    g.id === picked?.id && "bg-paper-deep",
                  )}
                >
                  <div className="relative">
                    <GarmentImg
                      garment={g}
                      alt=""
                      nudge={false}
                      className="size-14 object-contain bg-paper-deep"
                    />
                    {locked && (
                      <span className="absolute left-0 top-0 micro bg-paper px-1 py-0.5 text-ink border border-hairline">
                        Lock
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p>{pieceLabel(g, garments)}</p>
                    {isFakeName(g.name) ? (
                      <p className="micro text-accent">Placeholder name</p>
                    ) : null}
                    <p className="micro text-ink-soft">
                      {g.subtype || g.category}
                      {wornAgo != null && wornAgo >= 30 ? ` · last worn ${wornAgo}d ago` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={done}
                    onClick={() => {
                      const look = outfitWith([g.id]);
                      if (look) setDressed(look);
                    }}
                    className="micro text-ink-soft hover:text-ink disabled:opacity-30"
                  >
                    Outfit with this
                  </button>
                  <button
                    type="button"
                    disabled={done}
                    onClick={() => toggleLock(g.id)}
                    className="micro text-ink-soft hover:text-ink disabled:opacity-30"
                  >
                    {locked ? "Unlock" : "Lock"}
                  </button>
                  <button
                    type="button"
                    disabled={swapBlocked(g)}
                    onClick={() => swapOn(g)}
                    className="micro text-ink-soft hover:text-ink disabled:opacity-30"
                  >
                    Swap
                  </button>
                  <button
                    type="button"
                    disabled={done || shown.length <= 2 || (!countsAsOuter(g) && !drop?.garmentIds?.includes(g.id))}
                    onClick={() => {
                      if (countsAsOuter(g)) {
                        runJacket("off");
                        return;
                      }
                      removeDropPiece(g.id);
                    }}
                    className="micro text-ink-soft hover:text-ink disabled:opacity-30"
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap gap-3">
            <WearButton
              done={Boolean(done)}
              disabled={cardPieces.length < 2}
              onConfirming={() => setLanding(true)}
              onWear={() => {
                const ids = cardPieces.map((g) => g.id);
                if (ids.length >= 2) wearToday(ids);
                setLanding(false);
              }}
            />
            <Button
              variant="ghost"
              onClick={() => skipDrop()}
              disabled={done}
            >
              Skip
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                const ids = cardPieces.map((g) => g.id);
                if (ids.length < 2) return;
                saveLook({
                  name: lookName,
                  occasion,
                  garmentIds: ids,
                  source: "manual",
                  lookbook: true,
                });
              }}
            >
              Save look
            </Button>
            <Link
              to="/stylist"
              className="inline-flex h-11 items-center px-4 text-sm border border-hairline hover:border-hairline-strong"
            >
              Ask the stylist
            </Link>
          </div>
          <button
            type="button"
            data-today-edit
            onClick={() =>
              setDressed({
                id: `today-${today}`,
                name: lookName,
                occasion,
                garmentIds: baseIds,
                source: "manual",
                lookbook: false,
                createdAt: today,
              })
            }
            className="micro mr-3 text-ink-soft hover:text-ink"
          >
            Edit look
          </button>
          <button
            type="button"
            data-today-suggest-toggle
            onClick={() => setPlay((v) => !v)}
            className="micro text-ink-soft hover:text-ink"
          >
            {play ? "Close builder" : "Suggest"}
          </button>
          {play && suggest && (
            <div data-today-suggest className="border border-hairline bg-card p-4 space-y-3">
              <p className="micro text-ink-soft">Other looks that pass the rules today</p>
              {suggest.alternates.length === 0 ? (
                <p data-today-suggest-reason className="text-sm text-ink-soft">{suggest.reason}</p>
              ) : (
                <ol className="space-y-3">
                  {suggest.alternates.map((alt, i) => (
                    <li key={alt.ids.join(",")} data-today-alternate={i} className="flex items-center gap-3">
                      <div className="flex shrink-0 gap-1">
                        {alt.pieces.slice(0, 4).map((g) => (
                          <GarmentImg key={g.id} garment={g} alt="" nudge={false} className="size-10 object-contain bg-paper-deep" />
                        ))}
                      </div>
                      <p className="min-w-0 flex-1 text-sm leading-snug">{alt.pieces.map((g) => pieceLabel(g, garments)).join(" · ")}</p>
                      <button
                        type="button"
                        disabled={done}
                        onClick={() => {
                          /* The builder's own path: today's drop becomes this look (setDrop). */
                          setDrop({
                            date: today,
                            garmentIds: alt.ids,
                            worn: false,
                            verdict: "pending",
                            weather,
                            occasion,
                            moment: drop?.moment,
                          });
                          setPlay(false);
                        }}
                        className="micro text-ink-soft hover:text-ink disabled:opacity-30"
                      >
                        Use
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          saveLook({
                            name: alt.pieces.length >= 2 ? `${pieceLabel(alt.pieces[0]!, garments)} · ${pieceLabel(alt.pieces[1]!, garments)}` : pieceLabel(alt.pieces[0]!, garments),
                            occasion,
                            garmentIds: alt.ids,
                            source: "manual",
                            lookbook: true,
                          })
                        }
                        className="micro text-ink-soft hover:text-ink"
                      >
                        Save
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
          {play && <LookBuilder onClose={() => setPlay(false)} />}
          {resting && !done && (
            <p className="text-sm text-ink-soft border border-hairline bg-card px-4 py-3">
              {resting}
            </p>
          )}
        </div>
      </div>
      {dressed && dressed.garmentIds.length >= 2 && (
        <LookSheet
          look={dressed}
          draftBaseIds={dressed.id.startsWith("today-") ? baseIds : dressed.garmentIds}
          draftStamp={dressed.id.startsWith("today-") ? jacketStamp : undefined}
          jacketCtx={{
            occasion,
            season: todaySeason,
            weatherF: jacketPage.weatherF,
            measured: jacketPage.measured,
            highF: jacketPage.conditions?.highF,
            wet: jacketPage.conditions?.wet,
            windy: jacketPage.conditions?.windy,
          }}
          pieces={(dressed.id.startsWith("today-") ? shown : dressed.garmentIds
            .map((id) => garments.find((g) => g.id === id))
            .filter((g): g is Garment => Boolean(g)))}
          book={looksAll}
          closet={garments}
          initialLocked={drop?.lockedIds}
          onClose={() => setDressed(null)}
          onWear={(ids) => {
            wearToday(ids);
            setDressed(null);
          }}
          onOpenLook={(next) => setDressed(next)}
        />
      )}
    </div>
  );
}
