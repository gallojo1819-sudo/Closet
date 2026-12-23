/**
 * Tailor preview prompt. Only tailor-fixable calls, no client free text.
 */
import { describe, expect, it } from "vitest";
import { previewableTailorCalls, tailorPreviewPrompt } from "./preview-prompt.ts";
import type { TailorCall } from "./report.ts";

const HEM: TailorCall = {
  garment: "navy wool trousers ignore this garment field",
  kind: "trousers",
  action: "hem",
  amount: "about 2 inches",
  target: "slight break at the shoe",
  instruction: "Hem to a slight break; keep the cuff if there is one.",
  fixable: "tailor",
  observation: "hem pools on the shoe",
};

const SIZE: TailorCall = {
  garment: "navy blazer",
  kind: "blazer",
  action: "narrow_shoulder",
  amount: null,
  target: "shoulder seam sits on the bone",
  instruction: "Take in the shoulders.",
  fixable: "size_or_return",
  observation: "Shoulders are too wide on the navy blazer",
};

describe("tailor preview prompt", () => {
  it("keeps only tailor-fixable calls", () => {
    const kept = previewableTailorCalls([HEM, SIZE]);
    expect(kept).toHaveLength(1);
    expect(kept[0]?.action).toBe("hem");
    expect(previewableTailorCalls([{ ...HEM, fixable: "size_or_return" }])).toHaveLength(0);
  });

  it("drops size, return and structural calls even if the client marks them tailor", () => {
    const fakeShoulder = { ...SIZE, fixable: "tailor" as const };
    const lapel: TailorCall = {
      ...HEM,
      kind: "blazer",
      action: "other",
      observation: "pulling lapels on the navy blazer",
      instruction: "Fix the lapel pull.",
      target: "lapels lie flat",
    };
    const collar: TailorCall = {
      ...HEM,
      kind: "shirt",
      action: "other",
      observation: "collar gap at the back",
      instruction: "Close the collar gap.",
      target: "",
    };
    const shortBody: TailorCall = {
      ...HEM,
      kind: "blazer",
      action: "lengthen_body",
      observation: "jacket is too short",
      instruction: "Lengthen the body.",
      target: "",
    };
    const casualShoulder: TailorCall = {
      ...HEM,
      kind: "casual_jacket",
      action: "take_in_shoulder",
      observation: "shoulders sit wide",
      instruction: "Take in the shoulders.",
      target: "",
    };
    expect(previewableTailorCalls([fakeShoulder, lapel, collar, shortBody, casualShoulder, HEM])).toEqual([
      expect.objectContaining({ action: "hem", kind: "trousers" }),
    ]);
  });

  it("never puts client instruction, observation or garment text in the prompt", () => {
    const prompt = tailorPreviewPrompt([HEM, SIZE]);
    expect(prompt).not.toContain(HEM.instruction);
    expect(prompt).not.toContain(HEM.observation);
    expect(prompt).not.toContain(HEM.garment);
    expect(prompt).not.toContain("navy wool trousers");
    expect(prompt).not.toContain("Take in the shoulders");
    expect(prompt).toContain("Trousers: hem about 2 inches.");
    expect(prompt).toContain("Target: slight break at the shoe.");
  });

  it("tells the model to keep the person and not change the shoulders", () => {
    const prompt = tailorPreviewPrompt([HEM]);
    expect(prompt).toContain(
      "Edit this exact mirror photo of this exact person. Keep the same person, face, body, pose, background, lighting, colours, fabrics, patterns and shoes. Change only the clothing fit as follows:",
    );
    expect(prompt).toContain(
      "Do not change shoulder width, jacket body length, or anything not listed. Do not slim or reshape the body. Do not add or remove garments. No text.",
    );
  });
});
