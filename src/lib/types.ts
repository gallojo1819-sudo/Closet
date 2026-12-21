export const CATEGORIES = [
  "top",
  "bottom",
  "outerwear",
  "dress",
  "footwear",
  "accessory",
  "other",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const IMAGE_SOURCES = [
  "official",
  "segmented",
  "cutout",
  "photo",
] as const;

export type ImageSource = (typeof IMAGE_SOURCES)[number];

export type Tuck = "in" | "out" | "either";

/** How the piece sits. Missing on an old row means regular, unless the oversized list says otherwise. */
export type GarmentFit = "slim" | "regular" | "relaxed" | "oversized";

/** Who set the fit. Missing means the tag, or that nobody has chosen. A manual tap is never overwritten. */
export type FitSource = "tag" | "manual";

/** Hem length read from the photo. Separate from `fit`. Absent on old rows. */
export type CutLength = "cropped" | "regular" | "long";

/** How the body of a top or jacket sits. Not the same words as `GarmentFit`. */
export type CutFit = "fitted" | "regular" | "boxy" | "oversized";

/** Trouser leg, from the photo. Bottoms only. */
export type LegCut = "slim" | "tapered" | "straight" | "wide";

/** Knit weight from the photo. Tops and outerwear. */
export type KnitWeight = "light" | "mid" | "heavy";

/** Who set the cut fields. A manual tap is never overwritten by a later read. */
export type CutSource = "vision" | "manual";

/**
 * A field the person set by hand. Absent on an old row means nothing is manual,
 * except `fitSource: "manual"`, which still means fit. `size` is reserved for a later chip.
 */
export const MANUAL_FIELDS = [
  "name",
  "category",
  "subtype",
  "colors",
  "material",
  "brand",
  "notes",
  "seasons",
  "fit",
  "tuck",
  "size",
] as const;

export type ManualField = (typeof MANUAL_FIELDS)[number];

/** The single-garment check's answer: does the cut-out show exactly one piece? */
export type SingleVerdict = "yes" | "no" | "unclear";

/**
 * Stored beside a cut-out once the single-garment check has looked at it. Absent on every
 * cut-out made before Oct 16 2026: those never went through the check (the audit lists them).
 */
export type CutoutCheck = {
  one: SingleVerdict;
  /** A few words from the checker. Empty on yes. */
  why: string;
  /** ISO time the check ran. */
  at: string;
};

export type Garment = {
  id: string;
  name: string;
  category: Category;
  subtype: string;
  colors: string[];
  material: string;
  brand: string;
  notes: string;
  /**
   * The camera tag failed twice and the name is still "New piece". The sheet asks for a
   * category. Absent once a tag or an edit names the piece.
   */
  needsCategory?: boolean;
  formality: 1 | 2 | 3 | 4 | 5;
  warmth: 1 | 2 | 3 | 4 | 5;
  seasons: string[];
  imageSrc: string;
  cutoutSrc: string;
  imageSource: ImageSource;
  matteQuality: "clean" | "ok" | "busy";
  /** Plate was refused. The grid shows paper, not the phone photo. Absent on old rows. */
  reprint?: boolean;
  /** A real plate was saved. Absent until then. A camera filename is not this. */
  plated?: boolean;
  /** Single-garment check of the cut-out at cutoutSrc. Absent: never checked. */
  cutoutCheck?: CutoutCheck;
  demo: boolean;
  wornOn: string[];
  paid?: number;
  fit?: GarmentFit;
  /** Who chose `fit`. Missing on old rows: a later tag may still fill it. */
  fitSource?: FitSource;
  /** Hem length from the photo. Tops, knitwear, outerwear, dresses. Absent on old rows. */
  cutLength?: CutLength;
  /** Body cut from the photo. Tops, knitwear, outerwear, dresses. Absent on old rows. */
  cutFit?: CutFit;
  /** Leg cut from the photo. Bottoms only. Absent on old rows. */
  legCut?: LegCut;
  /** Knit weight from the photo. Tops, knitwear, outerwear. Absent on old rows. */
  knitWeight?: KnitWeight;
  /** Who set the cut fields. Missing: a later read may fill them. Manual is never overwritten. */
  cutSource?: CutSource;
  /**
   * Short visual phrases from the tag, for the upload photo search only.
   * Never shown. Absent on old rows.
   */
  cues?: string[];
  /**
   * Fields set by hand. A tag, a plate, or a sync must not overwrite these.
   * Missing on old rows: nothing is sticky, and `fitSource: "manual"` still protects fit.
   */
  manualFields?: ManualField[];
  /** How the shirt is worn. Missing on old closet.v6 garments → guessTuck. */
  tuck?: Tuck;
  /** Missing → default list (stylist/oversized.ts). */
  oversized?: boolean;
  productUrl?: string;
  /** Fingerprint of the source File so a dump cannot add the same JPEG twice. */
  fileHash?: string;
  /**
   * Which stored picture is the cover. Absent means the photo cut-out.
   * "render" shows the opt-in clean-up at imageKey(id, "r"). It never replaces :o or :c.
   * Optional on old rows. Try-on only reads it.
   */
  coverChoice?: "photo" | "render";
  archived: boolean;
  createdAt: string;
};

export type Look = {
  id: string;
  name: string;
  occasion: string;
  garmentIds: string[];
  source: "ai" | "manual";
  /** Auto Lookbook entry. Rebuilds may replace these; never wipe source "manual". */
  lookbook?: boolean;
  /** Quiet recipe stamp. Manual looks may omit. */
  recipeId?: string;
  /** Critic hid this look. It stays in the saved array. */
  rejected?: boolean;
  /** Closest-fill note. Hard house looks omit it. */
  gap?: string;
  /** House is off for this occasion or season. The card is the gate, not an outfit. */
  gate?: { occasion: string; season: string; text: string };
  /** Shown when a house has fewer than three legal looks. */
  needsPieces?: boolean;
  /** Required jacket had no uncapped legal outer. The card stays, without a jacket. */
  demoted?: "JKT-COV-1";
  createdAt: string;
};

export type StylistMessage = {
  id: string;
  role: "user" | "stylist";
  text: string;
  lookId?: string;
  garmentIds?: string[];
  /** Draft stays on the message so a reload still shows Save and Wear. */
  draftName?: string;
  draftOccasion?: Occasion | StyleFamily;
  /** Quiet technique name under the reply. Absent when none was used. */
  technique?: string;
  createdAt: string;
};

export type WeatherSnap = {
  f: number;
  label: string;
  code: number;
  /**
   * True when a weather service returned `f`, or when a frozen daily high is set on `highF`.
   * The season bucket's own reading leaves it unset, so a degree that moves inside the day
   * cannot move the look. `highF` is that frozen high; `f` stays the bucket reading beside it.
   */
  measured?: boolean;
  /** Frozen or forecast daily high, °F. Absent when the service did not send one. */
  highF?: number;
  /** Rain, drizzle, showers, thunder or snow, or a daily chance at the wet threshold. */
  wet?: boolean;
  /** Daily wind or gusts at the windy threshold. */
  windy?: boolean;
  /** Wind speed the reading was judged on, mph. */
  windMph?: number;
  /** Gust speed the reading was judged on, mph. */
  gustMph?: number;
  /** Daily chance of precipitation, percent. */
  precipPct?: number;
};

/**
 * The chip row on Lookbook, Today, and the stylist dock.
 * No house or brand names. Season chips are separate (SEASONS).
 */
export const OCCASIONS = [
  { id: "streetwear", label: "Streetwear" },
  { id: "preppy", label: "Preppy" },
  { id: "modern", label: "Modern" },
  { id: "workwear", label: "Workwear" },
  { id: "tailored", label: "Tailored" },
] as const;

export type StyleFamily = (typeof OCCASIONS)[number]["id"];

/**
 * Occasion ids already stored on looks and drops. The outfit engine still
 * speaks these. Saved looks keep them. Do not rewrite stored looks, and do
 * not treat one of these as a style family.
 */
export const STORED_OCCASIONS = [
  { id: "weekday", label: "Weekday" },
  { id: "out", label: "Out" },
  { id: "weekend", label: "Weekend" },
  { id: "comfy", label: "Comfy" },
  { id: "travel", label: "Travel" },
] as const;

export type Occasion = (typeof STORED_OCCASIONS)[number]["id"];

export function isStyleFamily(raw?: string | null): raw is StyleFamily {
  return raw === "streetwear" || raw === "preppy" || raw === "modern" || raw === "workwear" || raw === "tailored";
}

export function isStoredOccasion(raw?: string | null): raw is Occasion {
  return raw === "weekday" || raw === "out" || raw === "weekend" || raw === "comfy" || raw === "travel";
}

/**
 * Old closet.v6 client/dinner become Out. A stored id passes through.
 * Anything else, including a style-family chip, becomes weekday.
 * This does not write stored looks. Family rules are not this function:
 * a family id is unknown here, so it follows the unknown → weekday path.
 */
export function mapOccasion(raw?: string | null): Occasion {
  if (raw === "client" || raw === "dinner") return "out";
  if (isStoredOccasion(raw)) return raw;
  return "weekday";
}

const LEGACY_OCCASION_LABEL: Record<string, string> = {
  client: "Client",
  dinner: "Dinner",
};

/**
 * Label for a chip or a saved occasion. A family stays its own name.
 * An old occasion stays its old name, so a saved look stays readable
 * and is not shown as a family. Does not write.
 */
export function occasionLabel(raw?: string | null): string {
  if (!raw) return "";
  const family = OCCASIONS.find((row) => row.id === raw);
  if (family) return family.label;
  const stored = STORED_OCCASIONS.find((row) => row.id === raw);
  if (stored) return stored.label;
  return LEGACY_OCCASION_LABEL[raw] ?? raw;
}

export const SEASONS = [
  { id: "spring", label: "Spring" },
  { id: "summer", label: "Summer" },
  { id: "fall", label: "Fall" },
  { id: "winter", label: "Winter" },
] as const;

export type Season = (typeof SEASONS)[number]["id"];

export type Moment = "morning" | "day" | "evening";

export type DailyDrop = {
  date: string;
  garmentIds: string[];
  worn: boolean;
  verdict?: "pending" | "worn" | "skipped";
  weather?: WeatherSnap;
  /**
   * A stored occasion, or a style-family chip the user tapped on Today.
   * Old drops keep weekday, out, weekend, comfy, travel. Tapping a chip stores
   * the family id. Nothing here rewrites a saved look.
   */
  occasion?: Occasion | StyleFamily;
  moment?: Moment;
  /** Piece ids pinned on Today. Survive skip / occasion / reroll. */
  lockedIds?: string[];
  /** Quiet line when a lock forced the rest of the look to move. */
  lockNote?: string | null;
  /** ISO time of the last write the user made to this drop on a device. Older drops have none. */
  setAt?: string;
  /** comboKeys skipped today; cleared when the date changes. */
  skippedKeys?: string[];
};

export type WearEntry = {
  date: string;
  garmentIds: string[];
  verdict: "worn" | "skipped";
  /** Stored occasion, or the family chip that was on when the day was logged. Not rewritten. */
  occasion?: Occasion | StyleFamily;
};


