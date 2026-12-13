import { MANUAL_FIELDS, type FitSource, type Garment, type ManualField } from "./types.ts";

export type { ManualField };

type ManualRow = {
  manualFields?: readonly ManualField[] | readonly string[];
  fitSource?: FitSource;
};

function asRow(row: object | null | undefined): ManualRow | null {
  return row ? (row as ManualRow) : null;
}

function listed(row: object | null | undefined): Set<ManualField> {
  const set = new Set<ManualField>();
  const record = asRow(row);
  if (!record) return set;
  if (Array.isArray(record.manualFields)) {
    for (const field of record.manualFields) {
      if ((MANUAL_FIELDS as readonly string[]).includes(field)) set.add(field as ManualField);
    }
  }
  if (record.fitSource === "manual") set.add("fit");
  return set;
}

/** `fitSource: "manual"` counts as fit, including on a row saved before manualFields existed. */
export function isManual(row: object | null | undefined, field: ManualField): boolean {
  return listed(row).has(field);
}

/** Append fields. Does not mutate the row. Fit also keeps `fitSource: "manual"` for older readers. */
export function markManual<T extends ManualRow>(row: T, fields: readonly ManualField[]): T {
  const set = listed(row);
  for (const field of fields) set.add(field);
  if (set.size === 0) return row;
  const manualFields = MANUAL_FIELDS.filter((field) => set.has(field));
  return {
    ...row,
    manualFields,
    ...(set.has("fit") ? { fitSource: "manual" as const } : {}),
  };
}

/**
 * The only tag/plate patch. Manual fields are left out. A fit that still applies
 * is tagged `fitSource: "tag"` so a later hand tap can tell them apart.
 */
export function applyAiTag<T extends Record<string, unknown>>(
  row: object | null | undefined,
  tag: T,
): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(tag)) {
    if (key === "fitSource") continue;
    if ((MANUAL_FIELDS as readonly string[]).includes(key) && isManual(row, key as ManualField)) continue;
    out[key] = value;
  }
  if (out.fit !== undefined && !isManual(row, "fit")) {
    out.fitSource = tag.fitSource === "manual" ? "manual" : "tag";
  }
  return out as Partial<T>;
}

/** A sheet edit: the patch, plus every manual field the patch itself sets. */
export function stampUserPatch(row: Garment, patch: Partial<Garment>): Partial<Garment> {
  const fields = MANUAL_FIELDS.filter((field) => Object.prototype.hasOwnProperty.call(patch, field));
  if (fields.length === 0) return patch;
  const marked = markManual(row, fields);
  return {
    ...patch,
    manualFields: marked.manualFields,
    ...(marked.fitSource === "manual" ? { fitSource: "manual" as const } : {}),
  };
}

/** Union of both sides. Fit marked only by the old `fitSource` flag is included. */
export function unionManualFields(
  local: object | null | undefined,
  cloud: object | null | undefined,
): ManualField[] {
  const set = listed(local);
  for (const field of listed(cloud)) set.add(field);
  return MANUAL_FIELDS.filter((field) => set.has(field));
}
