import { LookCollage } from "@/components/closet/look-collage";
import {
  WEEK_LEN_FULL,
  WEEK_LEN_WEEKDAYS,
  WEEK_LOADING,
  WEEK_LOCK,
  WEEK_LOCKED,
  WEEK_MANUAL_HIGH,
  WEEK_MANUAL_RAIN,
  WEEK_MANUAL_WINDY,
  WEEK_NEXT,
  WEEK_NOTE,
  WEEK_NOTE_PLACEHOLDER,
  WEEK_PLAN_MINE,
  WEEK_PLAN_TITLE,
  WEEK_REPLAN,
  WEEK_SAVE_DAY,
  WEEK_SEASONAL_HEAD,
  WEEK_SWAP,
  WEEK_UNLOCK,
} from "@/lib/week/copy";
import { weekWeatherLine, type ManualWeekRow } from "@/lib/week/week-weather";
import type { WeekDay, WeekLength, WeekPlan } from "@/lib/week/week-plan";
import { dateFromIso } from "@/lib/trip/trip-weather";
import type { Garment } from "@/lib/types";

function weekdayDate(iso: string): string {
  return dateFromIso(iso).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function occasionLine(day: WeekDay): string {
  if (day.note.trim()) return day.note.trim();
  if (day.occasion === "out") return "Out";
  if (day.occasion === "weekend") return "Weekend";
  if (day.occasion === "comfy") return "Comfy";
  if (day.occasion === "travel") return "Travel";
  return "Weekday";
}

export function WeekPanel({
  today,
  city,
  place,
  length,
  nextWeek,
  showNextWeek,
  loading,
  plan,
  garments,
  manuals,
  needManual,
  forecastNote,
  onLength,
  onNextWeek,
  onPlan,
  onReplan,
  onSwap,
  onLock,
  onNote,
  onSave,
  onManual,
}: {
  today: string;
  city: string;
  place: string | null;
  length: WeekLength;
  nextWeek: boolean;
  showNextWeek: boolean;
  loading: boolean;
  plan: WeekPlan | null;
  garments: Garment[];
  manuals: ManualWeekRow[];
  needManual: boolean;
  forecastNote: string | null;
  onLength: (length: WeekLength) => void;
  onNextWeek: (on: boolean) => void;
  onPlan: () => void;
  onReplan: () => void;
  onSwap: (dayIndex: number) => void;
  onLock: (dayIndex: number) => void;
  onNote: (dayIndex: number, note: string) => void;
  onSave: (day: WeekDay) => void;
  onManual: (index: number, patch: Partial<ManualWeekRow>) => void;
}) {
  const cityLine = (place || city).trim();
  return (
    <section className="mt-12" data-week-panel>
      <h2 className="font-editorial text-3xl tracking-tight">{WEEK_PLAN_TITLE}</h2>
      <div className="mt-4 flex flex-wrap gap-2" data-week-length={length}>
        <button
          type="button"
          className={`h-10 border px-3 text-sm ${length === 5 ? "border-ink" : "border-hairline"}`}
          data-week-length-5
          onClick={() => onLength(5)}
        >
          {WEEK_LEN_WEEKDAYS}
        </button>
        <button
          type="button"
          className={`h-10 border px-3 text-sm ${length === 7 ? "border-ink" : "border-hairline"}`}
          data-week-length-7
          onClick={() => onLength(7)}
        >
          {WEEK_LEN_FULL}
        </button>
        {showNextWeek ? (
          <button
            type="button"
            className={`h-10 border px-3 text-sm ${nextWeek ? "border-ink" : "border-hairline"}`}
            data-week-next
            onClick={() => onNextWeek(!nextWeek)}
          >
            {WEEK_NEXT}
          </button>
        ) : null}
      </div>
      {cityLine ? <p className="mt-3 text-sm text-ink-soft">{cityLine}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {plan ? (
          <button type="button" className="h-11 border border-hairline px-4 text-sm" data-week-replan onClick={onReplan}>
            {WEEK_REPLAN}
          </button>
        ) : (
          <button type="button" className="h-11 bg-accent px-4 text-sm text-paper" data-week-plan onClick={onPlan}>
            {WEEK_PLAN_MINE}
          </button>
        )}
      </div>
      {loading ? (
        <p className="mt-4 text-sm text-ink-soft" data-week-plan-loading>
          {WEEK_LOADING}
        </p>
      ) : null}
      {forecastNote ? <p className="mt-3 text-sm text-ink-soft">{forecastNote}</p> : null}
      {needManual && manuals.length > 0 ? (
        <section className="mt-6">
          <p className="micro text-ink-soft">{WEEK_SEASONAL_HEAD}</p>
          <ul className="mt-3 grid gap-3">
            {manuals.map((row, i) => (
              <li key={plan?.days[i]?.date ?? i} className="grid gap-2 border border-hairline p-3 sm:grid-cols-4">
                <p className="text-sm">{plan?.days[i] ? weekdayDate(plan.days[i]!.date) : `Day ${i + 1}`}</p>
                <label className="grid gap-1">
                  <span className="micro text-ink-soft">{WEEK_MANUAL_HIGH}</span>
                  <input
                    type="number"
                    value={row.highF}
                    onChange={(e) => onManual(i, { highF: Number(e.target.value) })}
                    className="h-10 border border-hairline bg-transparent px-2 text-sm"
                    data-week-manual-high={i}
                  />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={row.rain}
                    onChange={(e) => onManual(i, { rain: e.target.checked })}
                    data-week-manual-rain={i}
                  />
                  {WEEK_MANUAL_RAIN}
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={row.windy}
                    onChange={(e) => onManual(i, { windy: e.target.checked })}
                    data-week-manual-windy={i}
                  />
                  {WEEK_MANUAL_WINDY}
                </label>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {plan ? (
        <ul className="mt-8 grid gap-8">
          {plan.days.map((day) => (
            <WeekDayCard
              key={day.date}
              day={day}
              today={today}
              garments={garments}
              onSwap={() => onSwap(day.index)}
              onLock={() => onLock(day.index)}
              onNote={(note) => onNote(day.index, note)}
              onSave={() => onSave(day)}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function WeekDayCard({
  day,
  today,
  garments,
  onSwap,
  onLock,
  onNote,
  onSave,
}: {
  day: WeekDay;
  today: string;
  garments: Garment[];
  onSwap: () => void;
  onLock: () => void;
  onNote: (note: string) => void;
  onSave: () => void;
}) {
  const past = day.date < today;
  const pieces = day.ids
    .map((id) => garments.find((g) => g.id === id))
    .filter((g): g is Garment => Boolean(g));
  return (
    <li
      className={`border border-hairline p-4 ${past ? "opacity-50" : ""}`}
      data-week-day={day.date}
      {...(past ? { "data-week-past": "" } : {})}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-editorial text-2xl tracking-tight">{weekdayDate(day.date)}</p>
        {day.locked ? (
          <p className="micro text-ink-soft" data-week-locked>
            {WEEK_LOCKED}
          </p>
        ) : null}
      </div>
      <p className="mt-2 text-sm text-ink-soft" data-week-day-weather>
        {weekWeatherLine(day.weather, day.weatherSource, day.lowF)}
      </p>
      <p className="mt-1 text-sm">{occasionLine(day)}</p>
      {day.ids.length === 0 ? (
        <p className="mt-3 text-sm text-ink-soft">{day.message}</p>
      ) : (
        <div className="mt-4">
          <LookCollage pieces={pieces} size="card" />
        </div>
      )}
      {day.message && day.ids.length > 0 ? <p className="mt-2 text-sm text-ink-soft">{day.message}</p> : null}
      {past ? null : (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="h-10 border border-hairline px-3 text-sm"
            data-week-swap
            onClick={onSwap}
            disabled={day.locked}
          >
            {WEEK_SWAP}
          </button>
          <button type="button" className="h-10 border border-hairline px-3 text-sm" data-week-lock onClick={onLock}>
            {day.locked ? WEEK_UNLOCK : WEEK_LOCK}
          </button>
          <label className="flex items-center gap-2 text-sm">
            <span className="micro text-ink-soft">{WEEK_NOTE}</span>
            <input
              type="text"
              key={`${day.date}|${day.note}`}
              defaultValue={day.note}
              maxLength={60}
              placeholder={WEEK_NOTE_PLACEHOLDER}
              className="h-10 border border-hairline bg-transparent px-2 text-sm"
              data-week-note
              onBlur={(e) => {
                if (e.target.value !== day.note) onNote(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
          </label>
          <button
            type="button"
            className="h-10 border border-hairline px-3 text-sm"
            data-week-save-day
            onClick={onSave}
          >
            {WEEK_SAVE_DAY}
          </button>
        </div>
      )}
    </li>
  );
}
