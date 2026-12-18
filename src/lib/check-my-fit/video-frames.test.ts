/**
 * @vitest-environment happy-dom
 *
 * Keyframe timestamps and the browser extractor's refusals. No upload, no store write.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CHECK_FRAMES_MAX_BYTES, CHECK_VIDEO_MAX_SEC } from "../ai-budget.ts";
import { CHECK_VIDEO_LONG_TEXT, CHECK_VIDEO_READ_TEXT, CHECK_VIDEO_TYPE_TEXT } from "../outfit-check-copy.ts";
import { extractVideoFrames, isVideoFile, pickFrameTimes } from "./video-frames.ts";

describe("pickFrameTimes", () => {
  it("returns three stamps under 4 seconds, away from 0 and the end", () => {
    const times = pickFrameTimes(3);
    expect(times).toHaveLength(3);
    expect(times[0]).toBeCloseTo(0.6);
    expect(times[1]).toBeCloseTo(1.5);
    expect(times[2]).toBeCloseTo(2.4);
    expect(times.every((t) => t > 0 && t < 3)).toBe(true);
  });

  it("returns four stamps from 4 to 30 seconds, away from 0 and the end", () => {
    for (const duration of [4, 15, 30]) {
      const times = pickFrameTimes(duration);
      expect(times).toHaveLength(4);
      expect(times[0]).toBeCloseTo(duration * 0.15);
      expect(times[1]).toBeCloseTo(duration * 0.45);
      expect(times[2]).toBeCloseTo(duration * 0.75);
      expect(times[3]).toBeCloseTo(duration * 0.9);
      expect(times.every((t) => t > 0 && t < duration)).toBe(true);
    }
  });

  it("rejects invalid, zero, negative and over-30s durations", () => {
    expect(() => pickFrameTimes(0)).toThrow(RangeError);
    expect(() => pickFrameTimes(-1)).toThrow(RangeError);
    expect(() => pickFrameTimes(Number.NaN)).toThrow(RangeError);
    expect(() => pickFrameTimes(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => pickFrameTimes(CHECK_VIDEO_MAX_SEC + 0.1)).toThrow(RangeError);
  });
});

describe("extractVideoFrames", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("refuses a file that is not a video", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "look.jpg", { type: "image/jpeg" });
    expect(isVideoFile(file)).toBe(false);
    await expect(extractVideoFrames(file)).resolves.toEqual({ ok: false, error: CHECK_VIDEO_TYPE_TEXT });
  });

  it("revokes the object URL when the clip cannot be read", async () => {
    const created: string[] = [];
    const revoked: string[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
      created.push("blob:clip");
      return "blob:clip";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
      revoked.push(String(url));
    });
    const file = new File([new Uint8Array([1, 2, 3, 4])], "turn.mp4", { type: "video/mp4" });
    const result = await extractVideoFrames(file);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect([CHECK_VIDEO_READ_TEXT, CHECK_VIDEO_LONG_TEXT]).toContain(result.error);
    expect(created).toEqual(["blob:clip"]);
    expect(revoked).toEqual(["blob:clip"]);
  });

  it("never uploads or stores the raw clip", () => {
    const src = readFileSync(resolve("src/lib/check-my-fit/video-frames.ts"), "utf8");
    expect(src).toContain("URL.revokeObjectURL");
    expect(src).toContain("finally");
    expect(src).not.toContain("putImage");
    expect(src).not.toContain("fetch(");
    expect(src).not.toContain("closet.v6");
    expect(CHECK_FRAMES_MAX_BYTES).toBe(Math.floor(2.4 * 1024 * 1024));
  });
});
