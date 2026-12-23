/**
 * Tailor check core with a mocked POST. No live xAI call.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { SIGNED_OUT } from "../auth/ai-quota.ts";
import { CHECK_OVERSIZE_TEXT, CHECK_TYPE_TEXT } from "../outfit-check-copy.ts";
import { VISION_MAX_TOKENS, xaiVisionJson, type XaiPost } from "../assistant/xai-adapter.ts";
import { TAILOR_NO_KEY_TEXT } from "./copy.ts";
import { tailorCheckCore, TAILOR_MAX_TOKENS, type TailorCheckDeps, type TailorCheckInput } from "./core.ts";
import { TAILOR_WOMENSWEAR_SENTENCE, tailorSystem } from "./prompt.ts";

const IMAGE = "data:image/jpeg;base64,QUJDRA==";

const OK_JSON = {
  photo: { personVisible: true, fullLength: true, straightOn: true, cannotJudge: [] },
  garments: [
    {
      garment: "navy wool trousers",
      kind: "trousers",
      observations: ["hem pools on the shoe"],
      calls: [
        {
          action: "hem",
          amount: "about 2 inches",
          amountVisible: true,
          target: "slight break",
          instruction: "Hem to a slight break.",
          fixable: "tailor",
        },
      ],
    },
  ],
  fitsWell: [],
};

function visionOk(usage?: { prompt_tokens: number; completion_tokens: number }) {
  return {
    choices: [{ message: { role: "assistant", content: JSON.stringify(OK_JSON) } }],
    ...(usage ? { usage } : {}),
  };
}

function depsOf(post: XaiPost, over: Partial<TailorCheckDeps> = {}): TailorCheckDeps {
  return { post, gate: async () => ({ ok: true }), hasKey: true, dev: true, ...over };
}

function inputOf(over: Partial<TailorCheckInput> = {}): TailorCheckInput {
  return { image: IMAGE, ...over };
}

describe("tailor check core", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("signed-out spends no quota and makes no POST", async () => {
    let posts = 0;
    let takes = 0;
    const res = await tailorCheckCore(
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
    const res = await tailorCheckCore(
      inputOf({ image: "data:image/gif;base64,R0lGODlh" }),
      depsOf(
        async () => {
          posts += 1;
          return { ok: true, json: visionOk() };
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

  it("an oversized image spends no quota", async () => {
    let takes = 0;
    const res = await tailorCheckCore(
      inputOf({ image: `data:image/jpeg;base64,${"A".repeat(3_400_000)}` }),
      depsOf(async () => ({ ok: true, json: visionOk() }), {
        gate: async () => {
          takes += 1;
          return { ok: true };
        },
      }),
    );
    expect(takes).toBe(0);
    expect(res).toEqual({ ok: false, error: CHECK_OVERSIZE_TEXT, reason: "image" });
  });

  it("a missing key spends no quota", async () => {
    let takes = 0;
    let posts = 0;
    const res = await tailorCheckCore(
      inputOf(),
      depsOf(
        async () => {
          posts += 1;
          return { ok: true, json: visionOk() };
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
    expect(res).toEqual({ ok: false, error: TAILOR_NO_KEY_TEXT, reason: "no_key" });
  });

  it("one check takes one quota unit, sends maxTokens 1400, and logs tokens", async () => {
    let takes = 0;
    const bodies: { max_tokens?: number; messages?: { content?: unknown }[] }[] = [];
    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      logs.push(String(line));
    });
    const post: XaiPost = async (raw) => {
      bodies.push(raw as { max_tokens?: number });
      return { ok: true, json: visionOk({ prompt_tokens: 1200, completion_tokens: 400 }) };
    };
    const res = await tailorCheckCore(
      inputOf({ wardrobe: "mens" }),
      depsOf(post, {
        gate: async () => {
          takes += 1;
          return { ok: true };
        },
      }),
    );
    expect(takes).toBe(1);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.max_tokens).toBe(TAILOR_MAX_TOKENS);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.report.canFix[0]?.action).toBe("hem");
    expect(logs.some((line) => line.includes("[closet] tailorCheck tokens in=1200 out=400") && line.includes("est_usd="))).toBe(true);
    expect(logs.join("\n")).not.toContain(IMAGE);
    const system = JSON.stringify(bodies[0]);
    expect(system).not.toContain(TAILOR_WOMENSWEAR_SENTENCE);
  });

  it("wardrobe womens or both adds the suffix; mens or absent does not", async () => {
    expect(tailorSystem(undefined)).toBe(tailorSystem("mens"));
    expect(tailorSystem("mens")).not.toContain(TAILOR_WOMENSWEAR_SENTENCE);
    expect(tailorSystem("womens")).toContain(TAILOR_WOMENSWEAR_SENTENCE);
    expect(tailorSystem("both")).toContain(TAILOR_WOMENSWEAR_SENTENCE);

    const systems: string[] = [];
    const post: XaiPost = async (raw) => {
      const messages = (raw as { messages?: { role?: string; content?: string }[] }).messages ?? [];
      systems.push(String(messages.find((m) => m.role === "system")?.content ?? ""));
      return { ok: true, json: visionOk() };
    };
    await tailorCheckCore(inputOf({ wardrobe: "womens" }), depsOf(post));
    await tailorCheckCore(inputOf(), depsOf(post));
    expect(systems[0]).toContain(TAILOR_WOMENSWEAR_SENTENCE);
    expect(systems[1]).not.toContain(TAILOR_WOMENSWEAR_SENTENCE);
  });

  it("xaiVisionJson still defaults to 600 tokens", async () => {
    const bodies: { max_tokens?: number }[] = [];
    await xaiVisionJson(
      async (raw) => {
        bodies.push(raw as { max_tokens?: number });
        return { ok: true, json: { choices: [{ message: { content: "{}" } }] } };
      },
      { models: ["grok-4.3"], image: IMAGE, system: "s", text: "t" },
    );
    expect(bodies[0]?.max_tokens).toBe(VISION_MAX_TOKENS);
    expect(VISION_MAX_TOKENS).toBe(600);
  });
});
