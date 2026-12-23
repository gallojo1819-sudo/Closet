/** User-facing lines for the What's on? page. */

export const WEEK_TITLE = "What's on?";
export const WEEK_PLACEHOLDER = "dinner in Soho, 48°";
export const WEEK_SUBMIT = "Show looks";
export const WEEK_MORE = "Show 3 more";
export const WEEK_SAVE = "Save look";
export const WEEK_CITY_LABEL = "City";
export const WEEK_EMPTY_INPUT = "Type what's coming up.";
export const WEEK_LOADING = "Checking the weather…";
export const WEEK_CITY_MISS = "City not found. Using a seasonal estimate.";
export const WEEK_FORECAST_FAIL = "Forecast unavailable. Using a seasonal estimate.";
export const WEEK_NO_LOOK = "No full look for this weather and occasion from your closet.";
export const WEEK_FEWER = "Fewer than three looks pass for this weather and occasion.";
export const WEEK_RELAXED = "Some rules were eased for this occasion.";
export const WEEK_EMPTY_MENS = "Add at least a top, a bottom and shoes to dress what's on.";
export const WEEK_EMPTY_WOMENS = "Add a dress or jumpsuit — or a top and bottom — plus shoes to dress what's on.";
export const WEEK_ADD = "Add a piece";
export const WEEK_ENTRY = "What's on? · Plan the week";

export const WEEK_CHIPS = ["Client lunch", "Dinner out", "Weekend", "Wedding"] as const;

export function occasionReadback(label: string, place: string | null, tempF: number | null): string {
  const bits = [label];
  if (place) bits.push(place);
  if (tempF !== null) bits.push(String(Math.round(tempF)) + "°F");
  return bits.join(" · ");
}

export function occasionWord(occasion: string, text: string): string {
  const lower = text.toLowerCase();
  if (/\bdinner\b/.test(lower)) return "Dinner";
  if (/\bclient\b/.test(lower) || /\blunch\b/.test(lower)) return "Client lunch";
  if (/\bwedding\b/.test(lower)) return "Wedding";
  if (/\bweekend\b/.test(lower)) return "Weekend";
  if (occasion === "out") return "Out";
  if (occasion === "weekend") return "Weekend";
  if (occasion === "comfy") return "Comfy";
  if (occasion === "travel") return "Travel";
  return "Weekday";
}
