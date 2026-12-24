/**
 * Week start dates for the Sunday planner. Pure: no React, no store, no clock.
 */
import { addDaysIso, weekdayIso } from "./occasion-parse.ts";

export type WeekLength = 5 | 7;

/** Sunday → tomorrow (Monday); Mon–Sat → this week's Monday. */
export function weekStartFor(today: string): string {
  const wd = weekdayIso(today);
  if (wd === 0) return addDaysIso(today, 1);
  return addDaysIso(today, 1 - wd);
}

/** The Monday after weekStartFor's week. */
export function nextWeekStart(today: string): string {
  return addDaysIso(weekStartFor(today), 7);
}

export function weekDates(start: string, length: WeekLength): string[] {
  const out: string[] = [];
  for (let i = 0; i < length; i += 1) out.push(addDaysIso(start, i));
  return out;
}

export function weekLastDate(start: string, length: WeekLength): string {
  return addDaysIso(start, length - 1);
}

export function isPastWeek(start: string, length: WeekLength, today: string): boolean {
  return weekLastDate(start, length) < today;
}

export function showNextWeekOption(today: string): boolean {
  const wd = weekdayIso(today);
  return wd === 0 || wd === 6;
}
