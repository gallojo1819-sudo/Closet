/**
 * Tailor preview core with a mocked POST. No live xAI call.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { SIGNED_OUT } from "../auth/ai-quota.ts";
import { CHECK_TYPE_TEXT } from "../outfit-check-copy.ts";
import { IMAGINE_MODEL } from "../tryon/model.ts";
import { TAILOR_PREVIEW_NOT_ELIGIBLE, TAILOR_PREVIEW_NO_KEY } from "./copy.ts";
import {
  tailorPreviewCore,
  type TailorPreviewDeps,
  type TailorPreviewInput,
  type TailorPreviewPost,
} from "./preview-core.ts";
import type { TailorCall } from "./report.ts";

const IMAGE = "data:image/jpeg;base64,QUJDRA==";
const EDITED = "data:image/png;base64,RU5B";

const HEM: TailorCall = {
  garment: "trousers",
  kind: "trousers",
  action: "hem",
  amount: "about 2 inches",
  target: "slight break",
  instruction: "Hem.",
  fixable: "tailor",
  observation: "hem pools",
};

function depsOf(post: TailorPreviewPost, over: Partial<TailorPreviewDeps> = {}): TailorPreviewDeps {
  return {
    post,
    gate: async () => ({ ok: true }),
    hasKey: true,
    readImage: async () => ({ ok: true, image: EDITED }),
    ...over,
  };
}

function inputOf(over: Partial<TailorPreviewInput> = {}): TailorPreviewInput {
  return { image: IMAGE, status: "ok", calls: [HEM], ...over };
}

describe("tailor preview core", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("signed-out spends no quota and makes no POST", async () => {
    let posts = 0;
    let takes = 0;
    const res = await tailorPreviewCore(
      inputOf({ image: "data:image/gif;base64,R0lGODlh" }),
      depsOf(
        async () => {
          posts += 1;
          return { ok: false, json: null, error: "no" };
        },
        {
          identify: async () => ({ ok: false, error: SIGNED_OUT }),
          gate: async () => {
            takes += 1;
            return { ok: true };
          },
        },
      ),
    );
    expect(posts).toBe(0);
    expect(takes).toBe(0);
    expect(res).toEqual({ ok: false, error: SIGNED_OUT, reason: "signed_out" });
  });

  it("a bad image spends no quota", async () => {
    let takes = 0;
    let posts = 0;
    const res = await tailorPreviewCore(
      inputOf({ image: "data:image/gif;base64,R0lGODlh" }),
      depsOf(
        async () => {
          posts += 1;
          return { ok: true, json: {} };
        },
        {
          gate: async () => {
            takes += 1;
            return { ok: true };
          },
        },
      ),
    );
    expect(takes).toBe(0);
    expect(posts).toBe(0);
    expect(res).toEqual({ ok: false, error: CHECK_TYPE_TEXT, reason: "image" });
  });

  it("ineligible reports make zero edits and take zero quota", async () => {
    for (const input of [
      inputOf({ status: "needs_better_photo" }),
      inputOf({ status: "nothing_to_alter", calls: [] }),
      inputOf({
        calls: [
          {
            ...HEM,
            kind: "blazer",
            action: "narrow_shoulder",
            fixable: "tailor",
            observation: "dropped shoulders",
          },
        ],
      }),
    ]) {
      let takes = 0;
      let posts = 0;
      const res = await tailorPreviewCore(
        input,
        depsOf(
          async () => {
            posts += 1;
            return { ok: true, json: {} };
          },
          {
            gate: async () => {
              takes += 1;
              return { ok: true };
            },
          },
        ),
      );
      expect(takes).toBe(0);
      expect(posts).toBe(0);
      expect(res).toEqual({ ok: false, error: TAILOR_PREVIEW_NOT_ELIGIBLE, reason: "not_eligible" });
    }
  });

  it("a missing key spends no quota", async () => {
    let takes = 0;
    let posts = 0;
    const res = await tailorPreviewCore(
      inputOf(),
      depsOf(
        async () => {
          posts += 1;
          return { ok: true, json: {} };
        },
        {
          hasKey: false,
          gate: async () => {
            takes += 1;
            return { ok: true };
          },
        },
      ),
    );
    expect(takes).toBe(0);
    expect(posts).toBe(0);
    expect(res).toEqual({ ok: false, error: TAILOR_PREVIEW_NO_KEY, reason: "no_key" });
  });

  it("one tap takes one quota unit and makes exactly one POST with the cheap edit fields", async () => {
    let takes = 0;
    const bodies: { model?: string; resolution?: string; quality?: string; prompt?: string }[] = [];
    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      logs.push(String(line));
    });
    const post: TailorPreviewPost = async (raw) => {
      bodies.push(raw as { model?: string; resolution?: string; quality?: string; prompt?: string });
      return { ok: true, json: { data: [{ b64_json: "RU5B" }] } };
    };
    const res = await tailorPreviewCore(
      inputOf(),
      depsOf(post, {
        gate: async () => {
          takes += 1;
          return { ok: true };
        },
      }),
    );
    expect(takes).toBe(1);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.model).toBe(IMAGINE_MODEL);
    expect(bodies[0]?.model).toBe("grok-imagine-image-2.0");
    expect(bodies[0]?.resolution).toBe("1k");
    expect(bodies[0]?.quality).toBe("low");
    expect(bodies[0]?.prompt).toContain("Keep the same person, face, body");
    expect(res).toEqual({ ok: true, image: EDITED });
    expect(logs.some((line) => /\[closet\] tailorPreview edits=1 calls=1 ms=\d+ ok=true/.test(line))).toBe(true);
    expect(logs.join("\n")).not.toContain(IMAGE);
    expect(logs.join("\n")).not.toContain("Keep the same person");
  });

  it("does not retry after a failed or timed-out edit", async () => {
    let posts = 0;
    const fail = await tailorPreviewCore(
      inputOf(),
      depsOf(async () => {
        posts += 1;
        return { ok: false, json: null, error: "xAI request failed" };
      }),
    );
    expect(posts).toBe(1);
    expect(fail.ok).toBe(false);
    if (!fail.ok) expect(fail.reason).toBe("model");

    posts = 0;
    const timed = await tailorPreviewCore(
      inputOf(),
      depsOf(async () => {
        posts += 1;
        return { ok: false, json: null, error: "xAI request timed out" };
      }),
    );
    expect(posts).toBe(1);
    expect(timed.ok).toBe(false);
    if (!timed.ok) expect(timed.reason).toBe("timeout");
  });
});
