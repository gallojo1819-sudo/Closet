import { LookCollage } from "@/components/closet/look-collage";
import {
  WEEK_CHIPS,
  WEEK_CITY_LABEL,
  WEEK_LOADING,
  WEEK_MORE,
  WEEK_PLACEHOLDER,
  WEEK_SAVE,
  WEEK_SUBMIT,
  WEEK_TITLE,
  WEEK_USE_FOR,
} from "@/lib/week/copy";
import { dateFromIso } from "@/lib/trip/trip-weather";
import { weatherLine } from "@/lib/trip/trip-weather";
import type { Garment, Occasion, WeatherSnap } from "@/lib/types";

export type WeekLookCard = {
  ids: string[];
  pieces: Garment[];
  name: string;
  occasion: Occasion;
};

export function OccasionPanel({
  text,
  city,
  loading,
  formNote,
  readback,
  weather,
  weatherSource,
  weatherNote,
  looks,
  reason,
  onText,
  onCity,
  onSubmit,
  onChip,
  onMore,
  onSave,
  useDays,
  onUseFor,
}: {
  text: string;
  city: string;
  loading: boolean;
  formNote: string | null;
  readback: string | null;
  weather: WeatherSnap | null;
  weatherSource: "manual" | "forecast" | "seasonal" | null;
  weatherNote: string | null;
  looks: WeekLookCard[];
  reason: string | null;
  onText: (value: string) => void;
  onCity: (value: string) => void;
  onSubmit: () => void;
  onChip: (value: string) => void;
  onMore: () => void;
  onSave: (look: WeekLookCard) => void;
  useDays?: { date: string; index: number }[];
  onUseFor?: (look: WeekLookCard, dayIndex: number) => void;
}) {
  return (
    <div>
      <p className="micro text-ink-soft">Week</p>
      <h1 className="mt-2 font-editorial text-4xl tracking-tight">{WEEK_TITLE}</h1>
      <form
        className="mt-8 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <label className="grid gap-1">
          <span className="micro text-ink-soft">{WEEK_TITLE}</span>
          <input
            type="text"
            value={text}
            maxLength={160}
            placeholder={WEEK_PLACEHOLDER}
            onChange={(e) => onText(e.target.value)}
            className="h-11 border border-hairline bg-transparent px-3 text-sm"
            autoComplete="off"
            data-week-input
          />
        </label>
        <label className="grid gap-1">
          <span className="micro text-ink-soft">{WEEK_CITY_LABEL}</span>
          <input
            type="text"
            value={city}
            maxLength={80}
            onChange={(e) => onCity(e.target.value)}
            className="h-11 border border-hairline bg-transparent px-3 text-sm"
            autoComplete="off"
            data-week-city
          />
        </label>
        <button type="submit" className="h-11 bg-accent px-4 text-sm text-paper" data-week-submit>
          {WEEK_SUBMIT}
        </button>
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        {WEEK_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            className="h-10 border border-hairline px-3 text-sm"
            data-week-chip={chip}
            onClick={() => onChip(chip)}
          >
            {chip}
          </button>
        ))}
      </div>
      {formNote ? <p className="mt-4 text-sm text-ink-soft">{formNote}</p> : null}
      {loading ? (
        <p className="mt-4 text-sm text-ink-soft" data-week-loading>
          {WEEK_LOADING}
        </p>
      ) : null}
      {readback ? (
        <p className="mt-6 text-sm" data-week-readback>
          {readback}
        </p>
      ) : null}
      {weather && weatherSource ? (
        <p className="mt-1 text-sm text-ink-soft" data-week-weather>
          {weatherLine(weather, weatherSource)}
        </p>
      ) : null}
      {weatherNote ? <p className="mt-1 text-sm text-ink-soft">{weatherNote}</p> : null}
      {looks.length > 0 ? (
        <ul className="mt-6 grid gap-6">
          {looks.map((look) => (
            <li key={look.ids.join("|")} className="border border-hairline p-4" data-week-look={look.ids.join("|")}>
              <LookCollage pieces={look.pieces} size="card" />
              <button
                type="button"
                className="mt-4 h-11 border border-hairline px-4 text-sm"
                data-week-save
                onClick={() => onSave(look)}
              >
                {WEEK_SAVE}
              </button>
              {onUseFor && useDays && useDays.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-2" data-week-use>
                  <span className="micro self-center text-ink-soft">{WEEK_USE_FOR}</span>
                  {useDays.map((day) => (
                    <button
                      key={day.date}
                      type="button"
                      className="h-10 border border-hairline px-3 text-sm"
                      data-week-use-day={day.date}
                      onClick={() => onUseFor(look, day.index)}
                    >
                      {dateFromIso(day.date).toLocaleDateString("en-US", { weekday: "short", day: "numeric" })}
                    </button>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {looks.length > 0 ? (
        <button type="button" className="mt-6 h-11 border border-hairline px-4 text-sm" data-week-more onClick={onMore}>
          {WEEK_MORE}
        </button>
      ) : null}
      {reason ? (
        <p className="mt-4 text-sm text-ink-soft" data-week-reason>
          {reason}
        </p>
      ) : null}
    </div>
  );
}
