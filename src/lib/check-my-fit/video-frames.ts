/**
 * Short-video keyframes for Check my fit. Timestamps are pure. The extractor
 * reads the clip in the browser, resizes each frame, and never uploads or
 * stores the raw video. Object URLs are revoked on every path.
 */
import {
  CHECK_FRAME_EDGE,
  CHECK_FRAME_MAX,
  CHECK_FRAME_QUALITY,
  CHECK_FRAMES_MAX_BYTES,
  CHECK_VIDEO_MAX_SEC,
} from "../ai-budget.ts";
import { dataUrlBytes, CHECK_FRAMES_OVERSIZE_TEXT, CHECK_VIDEO_LONG_TEXT, CHECK_VIDEO_READ_TEXT, CHECK_VIDEO_TYPE_TEXT } from "../outfit-check-copy.ts";

export type VideoFramesResult = { ok: true; frames: string[] } | { ok: false; error: string };

const VIDEO_NAME = /\.(mp4|mov|webm|m4v|avi|mkv)$/i;
const LOAD_MS = 8000;
const SEEK_MS = 4000;
const EDGE_STEPS = [CHECK_FRAME_EDGE, 960, 896, 800, 720] as const;
const QUALITY_STEPS = [CHECK_FRAME_QUALITY, 0.78, 0.72, 0.64, 0.56] as const;

/** Three stamps under 4s, four from 4s to 30s, kept off the black start and end. */
export function pickFrameTimes(durationSec: number): number[] {
  if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > CHECK_VIDEO_MAX_SEC) {
    throw new RangeError("That clip length cannot be read.");
  }
  const ratios = durationSec < 4 ? [0.2, 0.5, 0.8] : [0.15, 0.45, 0.75, 0.9];
  return ratios.map((ratio) => durationSec * ratio);
}

export function isVideoFile(file: { type: string; name: string }): boolean {
  const type = (file.type || "").toLowerCase();
  if (type.startsWith("video/")) return true;
  return VIDEO_NAME.test(file.name);
}

function waitFor(el: HTMLVideoElement, event: "loadedmetadata" | "seeked", ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("video"));
    }, ms);
    const ok = () => {
      cleanup();
      resolve();
    };
    const bad = () => {
      cleanup();
      reject(new Error("video"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      el.removeEventListener(event, ok);
      el.removeEventListener("error", bad);
    };
    el.addEventListener(event, ok);
    el.addEventListener("error", bad);
  });
}

function drawFrame(video: HTMLVideoElement, edge: number, quality: number): string {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) throw new Error("video");
  const scale = Math.min(1, edge / Math.max(width, height, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", quality);
}

function totalBytes(frames: readonly string[]): number {
  return frames.reduce((sum, frame) => sum + dataUrlBytes(frame), 0);
}

async function framesAt(video: HTMLVideoElement, times: readonly number[], edge: number, quality: number): Promise<string[]> {
  const frames: string[] = [];
  for (const time of times) {
    if (Math.abs(video.currentTime - time) > 0.04) {
      const sought = waitFor(video, "seeked", SEEK_MS);
      video.currentTime = time;
      await sought;
    }
    frames.push(drawFrame(video, edge, quality));
  }
  return frames;
}

async function shrinkToCap(video: HTMLVideoElement, times: readonly number[]): Promise<string[] | null> {
  for (const edge of EDGE_STEPS) {
    for (const quality of QUALITY_STEPS) {
      const frames = await framesAt(video, times, edge, quality);
      if (frames.length > CHECK_FRAME_MAX) return null;
      if (totalBytes(frames) <= CHECK_FRAMES_MAX_BYTES) return frames;
    }
  }
  return null;
}

/**
 * Pull 3 or 4 JPEG frames from a short clip. The file itself is not sent
 * anywhere. A clip over 30 seconds, or one the browser cannot decode, is refused.
 */
export async function extractVideoFrames(file: File): Promise<VideoFramesResult> {
  if (!isVideoFile(file)) return { ok: false, error: CHECK_VIDEO_TYPE_TEXT };
  let url: string | null = null;
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    url = URL.createObjectURL(file);
    video.src = url;
    await waitFor(video, "loadedmetadata", LOAD_MS);
    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) return { ok: false, error: CHECK_VIDEO_READ_TEXT };
    if (duration > CHECK_VIDEO_MAX_SEC) return { ok: false, error: CHECK_VIDEO_LONG_TEXT };
    let times: number[];
    try {
      times = pickFrameTimes(duration);
    } catch {
      return { ok: false, error: duration > CHECK_VIDEO_MAX_SEC ? CHECK_VIDEO_LONG_TEXT : CHECK_VIDEO_READ_TEXT };
    }
    const frames = await shrinkToCap(video, times);
    if (!frames || frames.length < 3) return { ok: false, error: frames ? CHECK_VIDEO_READ_TEXT : CHECK_FRAMES_OVERSIZE_TEXT };
    return { ok: true, frames };
  } catch {
    return { ok: false, error: CHECK_VIDEO_READ_TEXT };
  } finally {
    video.removeAttribute("src");
    video.load();
    if (url) URL.revokeObjectURL(url);
  }
}
