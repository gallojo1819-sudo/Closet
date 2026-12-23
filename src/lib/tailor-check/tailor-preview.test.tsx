/**
 * @vitest-environment happy-dom
 *
 * Tailor preview UI. The edit and the guard are mocked. No photo is stored.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TailorCheckResult } from "@/components/tailor-check/tailor-check-result";
import {
  TAILOR_AFTER_LABEL,
  TAILOR_BEFORE_LABEL,
  TAILOR_PREVIEW_CAPTION,
  TAILOR_PREVIEW_DRIFT,
  TAILOR_PREVIEW_FAILED,
  TAILOR_PREVIEW_LABEL,
  TAILOR_PREVIEW_LOADING,
} from "./copy.ts";
import type { TailorPreviewInput, TailorPreviewResult } from "./preview-core.ts";
import type { TailorReport } from "./report.ts";

vi.mock("@/lib/tailor-preview-ask", () => ({
  tailorPreview: vi.fn(),
}));

const IMAGE = "data:image/jpeg;base64,QUJD";
const AFTER = "data:image/jpeg;base64,RUZH";

const FIXABLE: TailorReport = {
  status: "ok",
  canFix: [
    {
      garment: "navy wool trousers",
      kind: "trousers",
      action: "hem",
      amount: "about 2 inches",
      target: "slight break on the shoe",
      instruction: "keep the cuff if there is one.",
      fixable: "tailor",
      observation: "hem pools on the shoe",
    },
  ],
  sizeOrReturn: [
    {
      garment: "navy blazer",
      kind: "blazer",
      action: "narrow_shoulder",
      amount: null,
      target: "",
      instruction: "size down or return instead of tailoring",
      fixable: "size_or_return",
      observation: "Shoulders are too wide on the navy blazer",
    },
  ],
  fitsWell: ["jacket length ends at the seat"],
  cannotJudge: ["cuffs"],
  photoNote: null,
};

const SIZE_ONLY: TailorReport = {
  ...FIXABLE,
  canFix: [],
};

const NOTHING: TailorReport = {
  status: "nothing_to_alter",
  canFix: [],
  sizeOrReturn: [],
  fitsWell: ["the hem sits clean"],
  cannotJudge: [],
  photoNote: null,
};

const BETTER: TailorReport = {
  status: "needs_better_photo",
  canFix: [],
  sizeOrReturn: [],
  fitsWell: [],
  cannotJudge: ["hem"],
  photoNote: "Use a straight-on, full-length mirror photo, head to shoes.",
};

describe("tailor preview", () => {
  let root: Root | null = null;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = "";
  });

  it("hides the button for needs_better_photo, nothing_to_alter and size-only results", () => {
    for (const report of [BETTER, NOTHING, SIZE_ONLY]) {
      const markup = renderToStaticMarkup(<TailorCheckResult image={IMAGE} report={report} />);
      expect(markup).not.toContain("data-tailor-preview-btn");
      expect(markup).not.toContain(TAILOR_PREVIEW_LABEL);
    }
  });

  it("shows the button with one fixable call and makes no call before tap", () => {
    const preview = vi.fn(async (_input: TailorPreviewInput): Promise<TailorPreviewResult> => ({ ok: true, image: AFTER }));
    const markup = renderToStaticMarkup(<TailorCheckResult image={IMAGE} report={FIXABLE} preview={preview} />);
    expect(markup).toContain("data-tailor-preview-btn");
    expect(markup).toContain(TAILOR_PREVIEW_LABEL);
    expect(preview).not.toHaveBeenCalled();
  });

  it("nothing_to_alter shows no header-only ticket", () => {
    const markup = renderToStaticMarkup(<TailorCheckResult image={IMAGE} report={NOTHING} />);
    expect(markup).toContain("Nothing needs tailoring");
    expect(markup).not.toContain("data-tailor-ticket");
    expect(markup).not.toContain("Tailor Ticket");
  });

  it("one tap makes one call, the toggle switches Before and After, and storage stays untouched", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const idb = { open: vi.fn() };
    vi.stubGlobal("indexedDB", idb);
    const calls: TailorPreviewInput[] = [];
    let release: (value: TailorPreviewResult) => void = () => {};
    const pending = new Promise<TailorPreviewResult>((resolve) => {
      release = resolve;
    });
    const preview = async (input: TailorPreviewInput) => {
      calls.push(input);
      return pending;
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        <TailorCheckResult image={IMAGE} report={FIXABLE} preview={preview} guard={async () => false} />,
      );
    });
    expect(calls).toHaveLength(0);
    const btn = document.querySelector("[data-tailor-preview-btn]") as HTMLButtonElement;
    await act(async () => {
      btn.click();
      btn.click();
    });
    expect(calls).toHaveLength(1);
    expect(document.body.textContent).toContain(TAILOR_PREVIEW_LOADING);
    expect(document.querySelector("[data-tailor-preview-loading]")).not.toBeNull();
    await act(async () => {
      release({ ok: true, image: AFTER });
      await pending;
    });
    expect(document.querySelector("[data-tailor-preview]")).not.toBeNull();
    expect(document.body.textContent).toContain(TAILOR_PREVIEW_CAPTION);
    const toggle = document.querySelector("[data-tailor-preview-toggle]") as HTMLElement;
    const afterBtn = [...toggle.querySelectorAll("button")].find((node) => node.textContent === TAILOR_AFTER_LABEL);
    const beforeBtn = [...toggle.querySelectorAll("button")].find((node) => node.textContent === TAILOR_BEFORE_LABEL);
    expect(beforeBtn?.getAttribute("aria-pressed")).toBe("true");
    await act(async () => {
      afterBtn?.click();
    });
    expect(afterBtn?.getAttribute("aria-pressed")).toBe("true");
    const phoneAfter = toggle.parentElement?.querySelector("[data-tailor-preview-after]") as HTMLImageElement | null;
    expect(phoneAfter?.getAttribute("src")).toBe(AFTER);
    expect(setItem).not.toHaveBeenCalled();
    expect(idb.open).not.toHaveBeenCalled();
    setItem.mockRestore();
    vi.unstubAllGlobals();
  });

  it("a failed preview keeps the calls and the ticket", async () => {
    const preview = async (): Promise<TailorPreviewResult> => ({
      ok: false,
      error: TAILOR_PREVIEW_FAILED,
      reason: "model",
    });
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<TailorCheckResult image={IMAGE} report={FIXABLE} preview={preview} guard={async () => false} />);
    });
    await act(async () => {
      (document.querySelector("[data-tailor-preview-btn]") as HTMLButtonElement).click();
    });
    expect(document.body.textContent).toContain(TAILOR_PREVIEW_FAILED);
    expect(document.querySelector("[data-tailor-preview-error]")).not.toBeNull();
    expect(document.body.textContent).toContain("Tailor can fix");
    expect(document.body.textContent).toContain("hem");
    expect(document.body.textContent).toContain("Tailor Ticket");
    expect(document.querySelector("[data-tailor-preview]")).toBeNull();
  });

  it("a drifted preview is hidden and the photo stays", async () => {
    const preview = async (): Promise<TailorPreviewResult> => ({ ok: true, image: AFTER });
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<TailorCheckResult image={IMAGE} report={FIXABLE} preview={preview} guard={async () => true} />);
    });
    await act(async () => {
      (document.querySelector("[data-tailor-preview-btn]") as HTMLButtonElement).click();
    });
    expect(document.body.textContent).toContain(TAILOR_PREVIEW_DRIFT);
    expect(document.querySelector("[data-tailor-preview]")).toBeNull();
    expect((document.querySelector("[data-tailor-photo]") as HTMLImageElement).getAttribute("src")).toBe(IMAGE);
    expect(document.body.textContent).toContain("Tailor can fix");
  });
});
