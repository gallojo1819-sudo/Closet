import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { OccasionPanel, type WeekLookCard } from "@/components/week/occasion-panel";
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
import { getDayWeather } from "@/lib/week/day-weather-fn";
import { occasionLooks } from "@/lib/week/occasion-looks";
import { occasionLookupDate, parseOccasionText } from "@/lib/week/occasion-parse";
import { resolveOccasionWeather } from "@/lib/week/occasion-weather";
import {
  WEEK_ADD,
  WEEK_EMPTY_INPUT,
  WEEK_EMPTY_MENS,
  WEEK_EMPTY_WOMENS,
  WEEK_TITLE,
  occasionReadback,
  occasionWord,
} from "@/lib/week/copy";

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
    setFormNote(null);
    setLoading(true);
    const today = todayNY();
    const parsed = parseOccasionText(trimmed, today);
    const resolved = await resolveOccasionWeather(parsed, {
      homeCity: city.trim() || null,
      today,
      todayWeather: drop?.date === today ? drop.weather : undefined,
      lookup: (input) => getDayWeather({ data: input }),
    });
    const date = occasionLookupDate(parsed, today);
    const skipped =
      drop?.date === today ? [...(drop.skippedKeys ?? [])] : [];
    const drawn = occasionLooks(pool, parsed, resolved.weather, {
      date,
      today,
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
    setLoading(false);
  };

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
        onCity={setCity}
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
      />
    </div>
  );
}
