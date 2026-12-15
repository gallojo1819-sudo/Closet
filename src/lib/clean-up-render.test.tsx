/**
 * The clean-up sheet: the cost is on screen before the call, the two pictures sit
 * side by side, and a failed render is not offered. Markup only. No image edit.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CleanUpPanel } from "@/components/closet/clean-up-panel";
import { CLEAN_UP_COST, CLEAN_UP_HIDDEN } from "./clean-up.ts";

const noop = () => {};

function panel(phase: "ask" | "busy" | "compare" | "hidden", renderSrc: string | null, note = "") {
  return renderToStaticMarkup(
    <CleanUpPanel
      phase={phase}
      originalSrc="data:image/jpeg;base64,b3JpZw"
      renderSrc={renderSrc}
      note={note}
      onClean={noop}
      onUseThis={noop}
      onUseOriginal={noop}
    />,
  );
}

describe("clean-up panel", () => {
  it("shows about 5¢ before the call and does not offer a choice yet", () => {
    const ask = panel("ask", null);
    expect(ask).toContain(CLEAN_UP_COST);
    expect(ask).toContain("Clean it up");
    expect(ask).toContain('data-clean-up="ask"');
    expect(ask).not.toContain("Use this");
    expect(ask).not.toContain("Use the cut-out");
    expect(ask).not.toMatch(/grok|xai|photoroom|openai|kling|fashn/i);
  });

  it("shows the original and the render, and only the two choices change the cover", () => {
    const compare = panel("compare", "data:image/jpeg;base64,cmVuZGVy");
    expect(compare).toContain('data-clean-up="compare"');
    expect(compare).toContain("Your photo");
    expect(compare).toContain("Cleaned up");
    expect(compare).toContain("data:image/jpeg;base64,b3JpZw");
    expect(compare).toContain("data:image/jpeg;base64,cmVuZGVy");
    expect(compare).toContain("Use this");
    expect(compare).toContain("Use the cut-out");
    expect(compare).toContain("data-use-render");
    expect(compare).toContain("data-use-original");
    expect(compare).not.toMatch(/grok|xai|photoroom|openai|kling|fashn/i);
  });

  it("does not offer a render that failed the check", () => {
    const hidden = panel("hidden", null, CLEAN_UP_HIDDEN);
    expect(hidden).toContain('data-clean-up="hidden"');
    expect(hidden).toContain("The photo is unchanged.");
    expect(hidden).not.toContain("Use this");
    expect(hidden).not.toContain("data-use-render");
    expect(hidden).toContain(CLEAN_UP_COST);
  });
});
