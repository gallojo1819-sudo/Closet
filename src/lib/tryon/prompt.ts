import type { TryOnProfile, TryOnSlot } from "./model.ts";

/**
 * Optional height and build, only when a profile already carries them.
 * A closet snapshot is not a profile: its other fields are ignored.
 */
export function readTryOnProfile(source: unknown): TryOnProfile | undefined {
  if (!source || typeof source !== "object") return undefined;
  const record = source as Record<string, unknown>;
  const nested = profileFields(record.profile);
  if (nested) return nested;
  if ("garments" in record || "refPhoto" in record) return undefined;
  return profileFields(record);
}

function profileFields(value: unknown): TryOnProfile | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const height = cleanProfile(record.height);
  const build = cleanProfile(record.build);
  if (!height && !build) return undefined;
  return {
    ...(height ? { height } : {}),
    ...(build ? { build } : {}),
  };
}

function cleanProfile(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, 40);
}

export function tryOnPassPrompt(opts: {
  name: string;
  slot: Exclude<TryOnSlot, "shoe">;
  first: boolean;
  profile?: TryOnProfile;
  tuck?: string;
}): string {
  const name = opts.name.trim().slice(0, 80) || "the garment";
  const who = "The person in image 1, same face, hair, skin tone and body shape.";
  const fit = [
    opts.profile?.height ? `Height ${opts.profile.height}.` : "",
    opts.profile?.build ? `Build ${opts.profile.build}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const change = opts.first
    ? `Image 2 is the only garment to put on: ${name} (${opts.slot}).`
    : `Image 2 is the only garment to add: ${name} (${opts.slot}). Keep the clothes already on the person.`;
  const negative =
    "Do not add shoes, a second layer, or any garment other than image 2. Do not change the face. Hands empty. Full body, plain studio background #F4EFE6. No text.";
  return [who, fit, change, negative, (opts.tuck ?? "").trim()].filter(Boolean).join(" ");
}
