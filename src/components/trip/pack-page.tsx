import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { LookCollage } from "@/components/closet/look-collage";
import { GarmentImg } from "@/components/closet/gimg";
import { useAccount } from "@/lib/cloud/account";
import { livePool } from "@/lib/rack";
import { rackCanDress } from "@/lib/lookbook";
import { useCloset } from "@/lib/store";
import { todayISO } from "@/lib/utils";
import { getTripForecast } from "@/lib/trip/forecast-fn";
import {
  addTripDays,
  tripDateList,
  validateTripForecastInput,
  type TripDayWeather,
} from "@/lib/trip/trip-forecast";
import {
  checklistDaysLabel,
  packingChecklist,
  planTrip,
  RELAXED_NOTE,
  setDayOccasion,
  setDayWeather,
  swapTripDay,
  validateTripInput,
  type TripDay,
  type TripMix,
  type TripOccasion,
  type TripPlan,
} from "@/lib/trip/trip-plan";
import { clearTripPlan, readTripPlan, tripOwner, writeTripPlan } from "@/lib/trip/trip-store";
import { useCurrentWardrobeMode } from "@/lib/wardrobe-mode";
import { womenswearOn } from "@/lib/one-piece";
import { dateFromIso, manualSnap, seasonalSnap, weatherLine } from "@/lib/trip/trip-weather";

const MIX_OPTIONS: { id: TripMix; label: string }[] = [
  { id: "casual", label: "Casual" },
  { id: "smart", label: "Smart" },
  { id: "dinner", label: "Dinner" },
  { id: "mixed", label: "Mixed" },
];

const DAY_OPTIONS: { id: TripOccasion; label: string }[] = [
  { id: "casual", label: "Casual" },
  { id: "smart", label: "Smart" },
  { id: "dinner", label: "Dinner" },
];

const LENGTHS = [2, 3, 4, 5, 6, 7] as const;

type ManualRow = { highF: number; rain: boolean; windy: boolean };

function weekdayDate(iso: string): string {
  return dateFromIso(iso).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function occasionLabel(occasion: TripOccasion): string {
  if (occasion === "casual") return "Casual";
  if (occasion === "dinner") return "Dinner";
  return "Smart";
}

function fillDays(
  startDate: string,
  days: number,
  forecast: TripDayWeather[] | null,
  manuals: ManualRow[],
): { weather: ReturnType<typeof seasonalSnap>; source: "forecast" | "manual" | "seasonal" }[] {
  const dates = tripDateList(startDate, days);
  return dates.map((date, i) => {
    const row = forecast?.[i];
    if (row?.source === "forecast" && row.weather) {
      return { weather: row.weather, source: "forecast" as const };
    }
    const manual = manuals[i];
    if (manual) {
      const snap = manualSnap(manual.highF, manual.rain, manual.windy);
      if (snap) return { weather: snap, source: "manual" as const };
    }
    return { weather: seasonalSnap(date), source: "seasonal" as const };
  });
}

function defaultManuals(startDate: string, days: number): ManualRow[] {
  return tripDateList(startDate, days).map((date) => {
    const snap = seasonalSnap(date);
    return { highF: snap.highF ?? snap.f, rain: false, windy: false };
  });
}

export function PackPage() {
  const garmentsAll = useCloset((s) => s.garments);
  const taste = useCloset((s) => s.taste);
  const journal = useCloset((s) => s.journal);
  const hydrated = useCloset((s) => s.hydrated);
  const account = useAccount();
  const owner = tripOwner(account.user?.id);
  const wardrobe = useCurrentWardrobeMode();
  const pool = useMemo(() => livePool(garmentsAll), [garmentsAll]);
  const canDress = rackCanDress(pool, womenswearOn(wardrobe) ? wardrobe : undefined);

  const [city, setCity] = useState("");
  const [startDate, setStartDate] = useState(todayISO);
  const [days, setDays] = useState<(typeof LENGTHS)[number]>(5);
  const [mix, setMix] = useState<TripMix>("mixed");
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [plan, setPlan] = useState<TripPlan | null>(null);
  const [manuals, setManuals] = useState<ManualRow[]>([]);
  const [needManual, setNeedManual] = useState(false);
  const [forecastNote, setForecastNote] = useState<string | null>(null);

  useEffect(() => {
    const stored = readTripPlan(owner);
    if (stored) {
      setPlan(stored);
      setCity(stored.input.city);
      setStartDate(stored.input.startDate);
      setDays(stored.input.days);
      setMix(stored.input.mix);
    } else {
      setPlan(null);
    }
  }, [owner]);

  const opts = {
    taste,
    journal,
    ownerSeed: owner,
    place: plan?.place,
    ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
  };

  const persist = (next: TripPlan | null) => {
    setPlan(next);
    if (next) writeTripPlan(owner, next);
    else clearTripPlan(owner);
  };

  const runPlan = async (manualOverride?: ManualRow[]) => {
    const input = validateTripInput({ city, startDate, days, mix });
    if (!input) {
      setFormError("Enter a city, a start date, and a trip of 2 to 7 days.");
      return;
    }
    const serverOk = validateTripForecastInput({ city: input.city, startDate: input.startDate, days: input.days });
    if (!serverOk) {
      setFormError("Enter a city, a start date, and a trip of 2 to 7 days.");
      return;
    }
    setFormError(null);
    setLoading(true);
    setForecastNote(null);
    let forecastDays: TripDayWeather[] | null = null;
    let place = input.city;
    let fallback = false;
    try {
      const result = await getTripForecast({ data: serverOk });
      if (result.ok) {
        forecastDays = result.days;
        place = result.place;
        fallback = result.days.some((d) => d.source === "seasonal");
      } else {
        fallback = true;
        setForecastNote(
          result.reason === "city-not-found"
            ? "City not found. Using a seasonal estimate."
            : "Forecast unavailable. Using a seasonal estimate.",
        );
      }
    } catch {
      fallback = true;
      setForecastNote("Forecast unavailable. Using a seasonal estimate.");
    }
    const rows = manualOverride ?? defaultManuals(input.startDate, input.days);
    setManuals(rows);
    setNeedManual(fallback);
    const weather = fillDays(input.startDate, input.days, forecastDays, fallback ? rows : []);
    const built = planTrip(pool, input, weather, {
      taste,
      journal,
      ownerSeed: owner,
      place,
      ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
    });
    setLoading(false);
    if ("empty" in built) {
      persist(null);
      return;
    }
    persist(built);
  };

  const onSwap = (index: number) => {
    if (!plan) return;
    persist(swapTripDay(plan, index, pool, { ...opts, place: plan.place }));
  };

  const onOccasion = (index: number, occasion: TripOccasion) => {
    if (!plan) return;
    persist(setDayOccasion(plan, index, occasion, pool, { ...opts, place: plan.place }));
  };

  const onManual = (index: number, patch: Partial<ManualRow>) => {
    const next = manuals.map((row, i) => (i === index ? { ...row, ...patch } : row));
    setManuals(next);
    if (!plan) return;
    const row = next[index];
    if (!row) return;
    const snap = manualSnap(row.highF, row.rain, row.windy);
    if (!snap) return;
    persist(setDayWeather(plan, index, snap, pool, { ...opts, place: plan.place }, "manual"));
  };

  const onCheck = (id: string, on: boolean) => {
    if (!plan) return;
    const checked = on ? [...new Set([...plan.checked, id])] : plan.checked.filter((x) => x !== id);
    persist({ ...plan, checked });
  };

  const checklist = plan ? packingChecklist(plan, pool, womenswearOn(wardrobe) ? wardrobe : undefined) : [];

  if (!hydrated) {
    return (
      <div className="mx-auto max-w-3xl px-4 md:px-6 py-8 md:py-12 rise">
        <p className="micro text-ink-soft">Pack</p>
        <h1 className="mt-2 font-editorial text-4xl tracking-tight">A trip from this closet.</h1>
      </div>
    );
  }

  if (!canDress) {
    return (
      <div className="mx-auto max-w-3xl px-4 md:px-6 py-8 md:py-12 rise" data-pack-page>
        <p className="micro text-ink-soft">Pack</p>
        <h1 className="mt-2 font-editorial text-4xl tracking-tight">A trip from this closet.</h1>
        <p className="mt-4 text-ink-soft">
          {womenswearOn(wardrobe)
            ? "Add a dress or jumpsuit — or a top and bottom — plus shoes to plan a trip."
            : "Add at least a top, a bottom and shoes to plan a trip."}
        </p>
        <Link to="/add" className="mt-4 inline-flex h-11 items-center bg-accent px-4 text-sm text-paper">
          Add a piece
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 md:px-6 py-8 md:py-12 rise" data-pack-page>
      <p className="micro text-ink-soft">Pack</p>
      <h1 className="mt-2 font-editorial text-4xl tracking-tight">A trip from this closet.</h1>
      <p className="mt-3 text-ink-soft max-w-xl">
        One look a day, packed from what you already own. Outerwear, bottoms and shoes repeat; tops stay fresh when the closet can.
      </p>

      <form
        className="mt-8 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void runPlan();
        }}
      >
        <label className="grid gap-1">
          <span className="micro text-ink-soft">Destination</span>
          <input
            type="text"
            value={city}
            maxLength={80}
            onChange={(e) => setCity(e.target.value)}
            className="h-11 border border-hairline bg-transparent px-3 text-sm"
            autoComplete="off"
          />
        </label>
        <label className="grid gap-1">
          <span className="micro text-ink-soft">Start date</span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="h-11 border border-hairline bg-transparent px-3 text-sm"
          />
        </label>
        <label className="grid gap-1">
          <span className="micro text-ink-soft">Length</span>
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value) as (typeof LENGTHS)[number])}
            className="h-11 border border-hairline bg-transparent px-3 text-sm"
          >
            {LENGTHS.map((n) => (
              <option key={n} value={n}>
                {n} days
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          <span className="micro text-ink-soft">Occasion mix</span>
          <select
            value={mix}
            onChange={(e) => setMix(e.target.value as TripMix)}
            className="h-11 border border-hairline bg-transparent px-3 text-sm"
          >
            {MIX_OPTIONS.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
        {formError ? <p className="text-sm text-accent">{formError}</p> : null}
        <button type="submit" className="h-11 bg-accent px-4 text-sm text-paper" disabled={loading}>
          Plan trip
        </button>
        {loading ? <p className="micro text-ink-soft">Checking the forecast…</p> : null}
        {forecastNote ? <p className="text-sm text-ink-soft">{forecastNote}</p> : null}
      </form>

      {needManual && manuals.length > 0 ? (
        <section className="mt-8">
          <p className="micro text-ink-soft">Seasonal estimate</p>
          <ul className="mt-3 grid gap-3">
            {manuals.map((row, i) => (
              <li key={addTripDays(startDate, i)} className="border border-hairline p-3 grid gap-2 sm:grid-cols-4">
                <p className="text-sm">Day {i + 1}</p>
                <label className="grid gap-1">
                  <span className="micro text-ink-soft">High °F</span>
                  <input
                    type="number"
                    value={row.highF}
                    onChange={(e) => onManual(i, { highF: Number(e.target.value) })}
                    className="h-10 border border-hairline bg-transparent px-2 text-sm"
                  />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={row.rain}
                    onChange={(e) => onManual(i, { rain: e.target.checked })}
                  />
                  Rain
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={row.windy}
                    onChange={(e) => onManual(i, { windy: e.target.checked })}
                  />
                  Windy
                </label>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {plan ? (
        <section className="mt-10">
          <p className="micro text-ink-soft">{plan.place}</p>
          <h2 className="mt-1 font-editorial text-3xl tracking-tight">Day by day</h2>
          <ul className="mt-6 grid gap-8">
            {plan.days.map((day) => (
              <DayCard
                key={day.date}
                day={day}
                garments={pool}
                onSwap={() => onSwap(day.index)}
                onOccasion={(occasion) => onOccasion(day.index, occasion)}
              />
            ))}
          </ul>

          <h2 className="mt-12 font-editorial text-3xl tracking-tight">Packing Checklist</h2>
          {checklist.length === 0 ? (
            <p className="mt-3 text-sm text-ink-soft">No pieces to pack from this plan.</p>
          ) : (
            <div className="mt-6 grid gap-8">
              {checklist.map((group) => (
                <section key={group.title}>
                  <p className="micro text-ink-soft">{group.title}</p>
                  <ul className="mt-3 grid gap-3">
                    {group.items.map((item) => {
                      const g = pool.find((piece) => piece.id === item.id);
                      const checked = plan.checked.includes(item.id);
                      return (
                        <li key={item.id} className="flex items-center gap-3 border border-hairline p-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => onCheck(item.id, e.target.checked)}
                            aria-label={`Pack ${item.name}`}
                          />
                          {g ? (
                            <GarmentImg garment={g} alt={item.name} separate className="size-14 shrink-0 photo-ground" />
                          ) : (
                            <div className="size-14 shrink-0 photo-ground" />
                          )}
                          <div className="min-w-0">
                            <p className="text-sm">{item.name}</p>
                            <p className="micro text-ink-soft">{checklistDaysLabel(item.days)}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
          <button
            type="button"
            className="mt-8 h-11 border border-hairline px-4 text-sm"
            onClick={() => {
              persist(null);
              setNeedManual(false);
              setForecastNote(null);
            }}
          >
            Clear trip
          </button>
        </section>
      ) : null}
    </div>
  );
}

function DayCard({
  day,
  garments,
  onSwap,
  onOccasion,
}: {
  day: TripDay;
  garments: ReturnType<typeof livePool>;
  onSwap: () => void;
  onOccasion: (occasion: TripOccasion) => void;
}) {
  const pieces = day.ids
    .map((id) => garments.find((g) => g.id === id))
    .filter((g): g is NonNullable<typeof g> => Boolean(g));
  return (
    <li className="border border-hairline p-4" data-pack-day={day.index + 1}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-editorial text-2xl tracking-tight">Day {day.index + 1}</p>
        <p className="micro text-ink-soft">{weekdayDate(day.date)}</p>
      </div>
      <p className="mt-2 text-sm text-ink-soft">{weatherLine(day.weather, day.weatherSource)}</p>
      <p className="mt-1 text-sm">{occasionLabel(day.occasion)}</p>
      {day.ids.length === 0 ? (
        <p className="mt-3 text-sm text-ink-soft">{day.note}</p>
      ) : (
        <div className="mt-4">
          <LookCollage pieces={pieces} size="card" />
        </div>
      )}
      {day.relaxed.length > 0 ? <p className="mt-2 text-sm text-ink-soft">{RELAXED_NOTE}</p> : null}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <span className="micro text-ink-soft">Occasion</span>
          <select
            value={day.occasion}
            onChange={(e) => onOccasion(e.target.value as TripOccasion)}
            className="h-10 border border-hairline bg-transparent px-2 text-sm"
          >
            {DAY_OPTIONS.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={onSwap} className="h-10 border border-hairline px-3 text-sm">
          Swap day
        </button>
      </div>
    </li>
  );
}
