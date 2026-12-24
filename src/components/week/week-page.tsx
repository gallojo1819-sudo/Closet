import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { OccasionPanel, type WeekLookCard } from "@/components/week/occasion-panel";
import { WeekPanel } from "@/components/week/week-panel";
import { useAccount } from "@/lib/cloud/account";
import { livePool } from "@/lib/rack";
import { rackCanDress } from "@/lib/lookbook";
import { nameLook } from "@/lib/look";
import { useCloset } from "@/lib/store";
import { todayNY } from "@/lib/utils";
import { tripOwner } from "@/lib/trip/trip-store";
import { useCurrentWardrobeMode } from "@/lib/wardrobe-mode";
import { womenswearOn } from "@/lib/one-piece";
import type { WeatherSnap } from "@/lib/types";
import { getDayWeather, getWeekForecast } from "@/lib/week/day-weather-fn";
import { occasionLooks } from "@/lib/week/occasion-looks";
import { occasionLookupDate, parseOccasionText } from "@/lib/week/occasion-parse";
import { resolveOccasionWeather } from "@/lib/week/occasion-weather";
import {
  WEEK_ADD,
  WEEK_EMPTY_INPUT,
  WEEK_EMPTY_MENS,
  WEEK_EMPTY_WOMENS,
  WEEK_FORECAST_FAIL,
  WEEK_TITLE,
  occasionReadback,
  occasionWord,
} from "@/lib/week/copy";
import {
  isPastWeek,
  nextWeekStart,
  showNextWeekOption,
  weekDates,
  weekStartFor,
  type WeekLength,
} from "@/lib/week/week-dates";
import {
  planWeek,
  repairMissingPieces,
  replanWeek,
  setWeekDayNote,
  setWeekDayWeather,
  setWeekLength,
  swapWeekDay,
  syncWeekWardrobe,
  toggleWeekDayLock,
  useOccasionLookForDay as placeOccasionLook,
  type WeekOpts,
  type WeekPlan,
} from "@/lib/week/week-plan";
import { readWeekState, writeWeekState } from "@/lib/week/week-store";
import { defaultManuals, fillWeekWeather, type ManualWeekRow } from "@/lib/week/week-weather";
import { manualSnap } from "@/lib/trip/trip-weather";

export function WeekPage() {
  const garmentsAll = useCloset((s) => s.garments);
  const taste = useCloset((s) => s.taste);
  const journal = useCloset((s) => s.journal);
  const hydrated = useCloset((s) => s.hydrated);
  const drop = useCloset((s) => s.drop);
  const saveLook = useCloset((s) => s.saveLook);
  const account = useAccount();
  const wardrobe = useCurrentWardrobeMode();
  const ownerSeed = tripOwner(account.user?.id);
  const pool = useMemo(() => livePool(garmentsAll), [garmentsAll]);
  const canDress = rackCanDress(pool, womenswearOn(wardrobe) ? wardrobe : undefined);

  const [text, setText] = useState("");
  const [city, setCity] = useState("");
  const [loading, setLoading] = useState(false);
  const [formNote, setFormNote] = useState<string | null>(null);
  const [readback, setReadback] = useState<string | null>(null);
  const [weather, setWeather] = useState<WeatherSnap | null>(null);
  const [weatherSource, setWeatherSource] = useState<"manual" | "forecast" | "seasonal" | null>(null);
  const [weatherNote, setWeatherNote] = useState<string | null>(null);
  const [looks, setLooks] = useState<WeekLookCard[]>([]);
  const [reason, setReason] = useState<string | null>(null);
  const [counter, setCounter] = useState(0);
  const [lastText, setLastText] = useState("");
  const occasionReq = useRef(0);

  const today = todayNY();
  const [length, setLength] = useState<WeekLength>(5);
  const [nextWeek, setNextWeek] = useState(false);
  const [plan, setPlan] = useState<WeekPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [manuals, setManuals] = useState<ManualWeekRow[]>([]);
  const [needManual, setNeedManual] = useState(false);
  const [forecastNote, setForecastNote] = useState<string | null>(null);
  const [place, setPlace] = useState<string | null>(null);
  const weekReq = useRef(0);

  const weekOpts = (): WeekOpts => ({
    garments: garmentsAll,
    taste,
    journal,
    skippedTodayKeys: drop?.date === today ? [...(drop.skippedKeys ?? [])] : [],
    today,
    ownerSeed,
    ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
  });

  const persist = (nextPlan: WeekPlan | null, nextCity = city) => {
    setPlan(nextPlan);
    writeWeekState(ownerSeed, { v: 1, owner: ownerSeed, homeCity: nextCity, plan: nextPlan });
  };

  const startDateOf = (useNext: boolean) => (useNext ? nextWeekStart(today) : weekStartFor(today));

  useEffect(() => {
    if (!hydrated) return;
    const stored = readWeekState(ownerSeed);
    if (!stored) {
      setPlan(null);
      setCity("");
      return;
    }
    setCity(stored.homeCity);
    if (!stored.plan || isPastWeek(stored.plan.startDate, stored.plan.length, todayNY())) {
      setPlan(null);
      return;
    }
    const live = new Set(livePool(garmentsAll).map((g) => g.id));
    let next = repairMissingPieces(stored.plan, live, {
      garments: garmentsAll,
      taste,
      journal,
      today: todayNY(),
      ownerSeed,
      ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
    });
    next = syncWeekWardrobe(next, {
      garments: garmentsAll,
      taste,
      journal,
      today: todayNY(),
      ownerSeed,
      ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
    });
    setPlan(next);
    setLength(next.length);
    setPlace(next.place);
    const fallback = next.days.length > 0 && next.days.every((d) => d.weatherSource !== "forecast");
    setNeedManual(fallback);
    if (fallback) {
      setManuals(
        next.days.map((d) => ({
          highF: d.weather.highF ?? d.weather.f,
          rain: d.weather.wet === true,
          windy: d.weather.windy === true,
        })),
      );
      setForecastNote(WEEK_FORECAST_FAIL);
    } else {
      setForecastNote(null);
    }
    if (next !== stored.plan) {
      writeWeekState(ownerSeed, { v: 1, owner: ownerSeed, homeCity: stored.homeCity, plan: next });
    }
  }, [hydrated, ownerSeed, garmentsAll, taste, journal, wardrobe]);

  const run = async (phrase: string, nextCounter: number) => {
    const trimmed = phrase.trim();
    if (!trimmed) {
      setFormNote(WEEK_EMPTY_INPUT);
      setLooks([]);
      setReason(null);
      setReadback(null);
      setWeather(null);
      setWeatherSource(null);
      setWeatherNote(null);
      return;
    }
    const req = occasionReq.current + 1;
    occasionReq.current = req;
    setFormNote(null);
    setLoading(true);
    try {
      const day = todayNY();
      const parsed = parseOccasionText(trimmed, day);
      const resolved = await resolveOccasionWeather(parsed, {
        homeCity: city.trim() || null,
        today: day,
        todayWeather: drop?.date === day ? drop.weather : undefined,
        lookup: (input) => getDayWeather({ data: input }),
      });
      if (occasionReq.current !== req) return;
      const date = occasionLookupDate(parsed, day);
      const skipped = drop?.date === day ? [...(drop.skippedKeys ?? [])] : [];
      const drawn = occasionLooks(pool, parsed, resolved.weather, {
        date,
        today: day,
        taste,
        journal,
        skippedTodayKeys: skipped,
        ownerSeed,
        counter: nextCounter,
        ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
      });
      const byId = new Map(pool.map((g) => [g.id, g]));
      const cards: WeekLookCard[] = drawn.looks.map((look) => {
        const pieces = look.ids.map((id) => byId.get(id)).filter((g): g is NonNullable<typeof g> => Boolean(g));
        return { ids: look.ids, pieces, name: nameLook(pieces), occasion: parsed.occasion };
      });
      const temp = resolved.weather.highF ?? resolved.weather.f;
      setReadback(occasionReadback(occasionWord(parsed.occasion, parsed.text), resolved.place, temp));
      setWeather(resolved.weather);
      setWeatherSource(resolved.source);
      setWeatherNote(resolved.note);
      setLooks(cards);
      setReason(drawn.reason);
      setCounter(nextCounter);
      setLastText(trimmed);
    } finally {
      if (occasionReq.current === req) setLoading(false);
    }
  };

  const loadAndPlan = async (nextLength: WeekLength, useNext: boolean, keep?: WeekPlan | null) => {
    const req = weekReq.current + 1;
    weekReq.current = req;
    setPlanLoading(true);
    const start = startDateOf(useNext);
    const cityName = city.trim() || "New York";
    const manualsNow = defaultManuals(start, nextLength);
    try {
      let result = null;
      try {
        result = await getWeekForecast({ data: { city: cityName, startDate: start, days: nextLength } });
      } catch {
        result = { ok: false as const, reason: "unavailable" as const };
      }
      if (weekReq.current !== req) return null;
      const filled = fillWeekWeather(start, nextLength, cityName, result);
      setManuals(manualsNow);
      setNeedManual(filled.needManual);
      setForecastNote(filled.note);
      setPlace(filled.place);
      const opts = weekOpts();
      let next: WeekPlan;
      if (keep && keep.startDate === start) {
        next = setWeekLength(keep, nextLength, filled.days, opts);
        next = { ...next, city: cityName, place: filled.place };
      } else {
        next = planWeek(
          { startDate: start, length: nextLength, city: cityName, place: filled.place, days: filled.days },
          opts,
        );
      }
      persist(next);
      setLength(nextLength);
      return next;
    } finally {
      if (weekReq.current === req) setPlanLoading(false);
    }
  };

  const useDays = useMemo(() => {
    const start = plan?.startDate ?? (nextWeek ? nextWeekStart(today) : weekStartFor(today));
    const dates = plan ? plan.days.map((d) => d.date) : weekDates(start, 5);
    return dates
      .map((date, index) => ({ date, index }))
      .filter((row) => row.date >= today);
  }, [plan, nextWeek, today]);

  if (!hydrated) {
    return (
      <div className="mx-auto max-w-3xl px-4 md:px-6 py-8 md:py-12 rise">
        <p className="micro text-ink-soft">Week</p>
        <h1 className="mt-2 font-editorial text-4xl tracking-tight">{WEEK_TITLE}</h1>
      </div>
    );
  }

  if (!canDress) {
    return (
      <div className="mx-auto max-w-3xl px-4 md:px-6 py-8 md:py-12 rise" data-week-page data-week-empty>
        <p className="micro text-ink-soft">Week</p>
        <h1 className="mt-2 font-editorial text-4xl tracking-tight">{WEEK_TITLE}</h1>
        <p className="mt-4 text-ink-soft">{womenswearOn(wardrobe) ? WEEK_EMPTY_WOMENS : WEEK_EMPTY_MENS}</p>
        <Link to="/add" className="mt-4 inline-flex h-11 items-center bg-accent px-4 text-sm text-paper">
          {WEEK_ADD}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 md:px-6 py-8 md:py-12 rise" data-week-page>
      <OccasionPanel
        text={text}
        city={city}
        loading={loading}
        formNote={formNote}
        readback={readback}
        weather={weather}
        weatherSource={weatherSource}
        weatherNote={weatherNote}
        looks={looks}
        reason={reason}
        onText={setText}
        onCity={(value) => {
          setCity(value);
          writeWeekState(ownerSeed, { v: 1, owner: ownerSeed, homeCity: value, plan });
        }}
        onSubmit={() => {
          void run(text, 0);
        }}
        onChip={(chip) => {
          setText(chip);
          void run(chip, 0);
        }}
        onMore={() => {
          void run(lastText || text, counter + 1);
        }}
        onSave={(look) => {
          if (look.ids.length < 2) return;
          saveLook({
            name: look.name,
            occasion: look.occasion,
            garmentIds: look.ids,
            source: "manual",
            lookbook: true,
          });
        }}
        useDays={useDays}
        onUseFor={(look, dayIndex) => {
          void (async () => {
            let current = plan;
            if (!current) current = await loadAndPlan(5, nextWeek, null);
            if (!current) return;
            const next = placeOccasionLook(current, dayIndex, look.ids, weekOpts());
            persist(next);
          })();
        }}
      />
      <WeekPanel
        today={today}
        city={city}
        place={place}
        length={length}
        nextWeek={nextWeek}
        showNextWeek={showNextWeekOption(today)}
        loading={planLoading}
        plan={plan}
        garments={pool}
        manuals={manuals}
        needManual={needManual}
        forecastNote={forecastNote}
        onLength={(nextLength) => {
          setLength(nextLength);
          if (!plan) return;
          if (nextLength === plan.length) return;
          if (nextLength < plan.length) {
            persist(setWeekLength(plan, nextLength, [], weekOpts()));
            return;
          }
          void loadAndPlan(nextLength, nextWeek, plan);
        }}
        onNextWeek={(on) => {
          setNextWeek(on);
          setPlan(null);
        }}
        onPlan={() => {
          void loadAndPlan(length, nextWeek, null);
        }}
        onReplan={() => {
          if (!plan) return;
          persist(replanWeek(plan, weekOpts()));
        }}
        onSwap={(dayIndex) => {
          if (!plan) return;
          persist(swapWeekDay(plan, dayIndex, weekOpts()));
        }}
        onLock={(dayIndex) => {
          if (!plan) return;
          persist(toggleWeekDayLock(plan, dayIndex));
        }}
        onNote={(dayIndex, note) => {
          if (!plan) return;
          persist(setWeekDayNote(plan, dayIndex, note, weekOpts()));
        }}
        onSave={(day) => {
          if (day.ids.length < 2) return;
          const pieces = day.ids.map((id) => pool.find((g) => g.id === id)).filter((g): g is NonNullable<typeof g> => Boolean(g));
          saveLook({
            name: nameLook(pieces),
            occasion: day.occasion,
            garmentIds: day.ids,
            source: "manual",
            lookbook: true,
          });
        }}
        onManual={(index, patch) => {
          const nextManuals = manuals.map((row, i) => (i === index ? { ...row, ...patch } : row));
          setManuals(nextManuals);
          if (!plan) return;
          const row = nextManuals[index];
          if (!row) return;
          const snap = manualSnap(row.highF, row.rain, row.windy);
          if (!snap) return;
          persist(setWeekDayWeather(plan, index, snap, "manual", weekOpts()));
        }}
      />
    </div>
  );
}
