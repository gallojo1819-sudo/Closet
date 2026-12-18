/**
 * The stylist ask's time budget, shared by the server (ai.ts) and the client (stylist-session.ts).
 * The server answers inside SERVER_DEADLINE_MS whatever the model does: the notes read is capped
 * at NOTES_TIMEOUT_MS and runs beside the prompt build, one model call gets the budget that is
 * left, a second only when enough remains, and the closet answers for the rest. The client waits
 * that long plus a margin (ASK_DEADLINE_MS in stylist-session.ts). A leaf module: no imports.
 */

/** The whole server-side ask, gate to answer. */
export const SERVER_DEADLINE_MS = 6500;
/** How long the stylist waits for the account's notes before answering without them. */
export const NOTES_TIMEOUT_MS = 1500;
/** The least time left for which a further model call is worth starting. */
export const MIN_MODEL_MS = 2000;

/** One phase of an ask, with the milliseconds it took. For the dev log and the timing test. */
export type AskPhase = { phase: string; ms: number };

/** One On me image edit may take this long. Other xAI calls keep XAI_TIMEOUT_MS. A multi-pass try-on shares the budget via onMePassMs. */
export const ONME_TIMEOUT_MS = 50000;
/** The whole On me server call, both edits if any: under the 60 s function limit. */
export const ONME_SERVER_BUDGET_MS = 55000;
/** The least time left for which the 422 retry is worth starting. */
export const ONME_MIN_RETRY_MS = 20000;

/** The 422 retry's timeout: the budget left after `elapsedMs`, or null when under ONME_MIN_RETRY_MS is left. */
export function onMeRetryMs(elapsedMs: number): number | null {
  const left = ONME_SERVER_BUDGET_MS - elapsedMs;
  return left >= ONME_MIN_RETRY_MS ? left : null;
}

/** The edit-result download must finish by this point: the 55 s budget plus 3 s, inside the 60 s function limit. */
export const ONME_DOWNLOAD_DEADLINE_MS = 58000;

/** Milliseconds left for the result download: whatever remains before 58 s, never under 1 s. */
export function onMeDownloadMs(elapsedMs: number): number {
  return Math.max(1000, ONME_DOWNLOAD_DEADLINE_MS - elapsedMs);
}

/**
 * One pass of a multi-garment try-on. A share of the 55 s budget,
 * never above the 50 s single-edit cap, never under 1 s.
 */
export function onMePassMs(elapsedMs: number, passesLeft: number): number {
  const left = ONME_SERVER_BUDGET_MS - elapsedMs;
  const share = Math.floor(left / Math.max(1, passesLeft));
  return Math.min(ONME_TIMEOUT_MS, Math.max(1000, share));
}

/** The whole outfit-check server call (one vision call, then the text loop), under the 60 s function limit. */
export const CHECK_SERVER_MS = 25000;
/** How long the dock waits for a photo check. The 9 s text deadline is too short for vision plus tools. */
export const CHECK_DEADLINE_MS = 30000;
/** One look ask: no vision, four tool steps. Same server budget as a photo check, under the 60 s function limit. */
export const LOOK_ASK_SERVER_MS = 25000;
/** How long the dock waits for a look ask. Same client wait as a photo check. */
export const LOOK_ASK_DEADLINE_MS = 30000;
/** Long edge of the photo sent to the check, in pixels. */
export const CHECK_PHOTO_EDGE = 1024;
/** JPEG quality of that photo. */
export const CHECK_PHOTO_QUALITY = 0.8;
/** The photo is refused after the resize when the JPEG is larger than this. */
export const CHECK_PHOTO_MAX_BYTES = Math.floor(1.5 * 1024 * 1024);
/** A short outfit clip may run this long. Longer clips are refused before any frame is sent. */
export const CHECK_VIDEO_MAX_SEC = 30;
/** At most this many keyframes from one clip, sent together in one vision call. */
export const CHECK_FRAME_MAX = 4;
/** Long edge of each extracted keyframe, in pixels. */
export const CHECK_FRAME_EDGE = 1024;
/** JPEG quality of each extracted keyframe. */
export const CHECK_FRAME_QUALITY = 0.8;
/** All keyframes together stay under this, well below the host body limit. */
export const CHECK_FRAMES_MAX_BYTES = Math.floor(2.4 * 1024 * 1024);
