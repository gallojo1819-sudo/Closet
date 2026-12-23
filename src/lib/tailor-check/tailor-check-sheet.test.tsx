/**
 * @vitest-environment happy-dom
 *
 * Tailor check button and sheet. The model is mocked. No photo is stored.
 */
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TailorCheckButton } from "@/components/tailor-check/tailor-check-button";
import { TailorCheckResult } from "@/components/tailor-check/tailor-check-result";
import { TailorCheckSheet } from "@/components/tailor-check/tailor-check-sheet";
import { patchAccount } from "@/lib/cloud/account";
import { TAILOR_BUTTON_LABEL, TAILOR_LOADING_TEXT, TAILOR_SIGN_IN_LABEL } from "./copy.ts";
import type { TailorCheckInput, TailorCheckResult as TailorResult } from "./core.ts";
import type { TailorReport } from "./report.ts";

vi.mock("@/lib/tailor-check-ask", () => ({
  tailorCheck: vi.fn(),
}));

vi.mock("@/lib/tailor-preview-ask", () => ({
  tailorPreview: vi.fn(),
}));

vi.mock("@/components/closet/overlay", () => ({
  Overlay: ({ children }: { children: ReactNode }) => <div data-overlay>{children}</div>,
}));

const IMAGE = "data:image/jpeg;base64,QUJD";

const REPORT: TailorReport = {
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

describe("tailor check sheet", () => {
  let root: Root | null = null;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    patchAccount({ pending: false, user: { id: "user-1", email: null } });
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = "";
    patchAccount({ pending: true, user: null });
  });

  it("the button is labelled Tailor check, and signed out asks to sign in", () => {
    const markup = renderToStaticMarkup(<TailorCheckButton auth="in" />);
    expect(markup).toContain(TAILOR_BUTTON_LABEL);
    expect(markup).toContain("data-tailor-check");
    const signedOut = renderToStaticMarkup(<TailorCheckButton auth="out" />);
    expect(signedOut).toContain(TAILOR_SIGN_IN_LABEL);
    expect(signedOut).toContain("disabled");
    const today = readFileSync(resolve("src/routes/index.tsx"), "utf8");
    const book = readFileSync(resolve("src/routes/lookbook.tsx"), "utf8");
    expect(today).toContain("<TailorCheckButton");
    expect(book).toContain("<TailorCheckButton");
    expect(today).toContain("<CheckMyFitButton");
    expect(book).toContain("<CheckMyFitButton");
  });

  it("the sheet offers both photo inputs and no video", () => {
    const sheet = readFileSync(resolve("src/components/tailor-check/tailor-check-sheet.tsx"), "utf8");
    expect(sheet).toContain("Take photo");
    expect(sheet).toContain("Choose from Photos");
    expect(sheet).toContain("PhotoSourceInputs");
    expect(sheet).not.toContain("Upload short video");
    expect(sheet).not.toContain("video/*");
  });

  it("result sections, ticket copy, and no score text", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const markup = renderToStaticMarkup(<TailorCheckResult image={IMAGE} report={REPORT} />);
    expect(markup).toContain("Tailor can fix");
    expect(markup).toContain("Size or return instead");
    expect(markup).toContain("Fits well");
    expect(markup).toContain("data-tailor-cannot");
    expect(markup).toContain("Couldn");
    expect(markup).toContain("Tailor Ticket");
    expect(markup).toContain("Copy");
    expect(markup).toContain("Print");
    expect(markup).not.toMatch(/\b(score|rating|stars?|percent)\b/i);
    expect(markup).not.toMatch(/\$\d/);

    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<TailorCheckResult image={IMAGE} report={REPORT} />);
    });
    const copy = document.querySelector("[data-tailor-copy]") as HTMLButtonElement;
    await act(async () => {
      copy.click();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]?.[0] ?? "").toContain("TAILOR TICKET");
    expect(writeText.mock.calls[0]?.[0] ?? "").toContain("Please alter:");
  });

  it("a prepared photo checks once, writes no storage, and paints the ticket", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const idb = { open: vi.fn() };
    vi.stubGlobal("indexedDB", idb);
    const calls: TailorCheckInput[] = [];
    const result: TailorResult = { ok: true, report: REPORT };
    let release: (value: TailorResult) => void = () => {};
    const pending = new Promise<TailorResult>((resolvePromise) => {
      release = resolvePromise;
    });
    const check = async (input: TailorCheckInput) => {
      calls.push(input);
      return pending;
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<TailorCheckSheet image={IMAGE} onClose={() => {}} check={check} />);
    });
    expect(document.body.textContent).toContain(TAILOR_LOADING_TEXT);
    await act(async () => {
      release(result);
      await pending;
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.image).toBe(IMAGE);
    expect(calls[0]?.wardrobe === "mens" || calls[0]?.wardrobe === "womens" || calls[0]?.wardrobe === "both").toBe(true);
    expect(document.body.textContent).toContain("Tailor can fix");
    expect(document.body.textContent).toContain("TAILOR TICKET");
    expect(setItem).not.toHaveBeenCalled();
    expect(idb.open).not.toHaveBeenCalled();
    setItem.mockRestore();
    vi.unstubAllGlobals();
  });

  it("a photo that fails the free precheck makes no server call", async () => {
    const calls: TailorCheckInput[] = [];
    const check = async (input: TailorCheckInput) => {
      calls.push(input);
      return { ok: true as const, report: REPORT };
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        <TailorCheckSheet
          onClose={() => {}}
          check={check}
          prepare={async () => ({ ok: true, image: IMAGE })}
          precheck={async () => ({ ok: false, error: "Turn the phone upright. A try-on photo is portrait. Use a straight-on, full-length mirror photo, head to shoes." })}
        />,
      );
    });
    const input = document.querySelector('input[aria-label="Choose from Photos"]') as HTMLInputElement;
    const file = new File([new Uint8Array([1, 2, 3])], "mirror.jpg", { type: "image/jpeg" });
    await act(async () => {
      Object.defineProperty(input, "files", { value: [file] });
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(calls).toHaveLength(0);
    expect(document.body.textContent).toContain("Use a straight-on, full-length mirror photo, head to shoes.");
  });

  it("a prepare failure clears the last photo and result", async () => {
    const check = async () => ({ ok: true as const, report: REPORT });
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<TailorCheckSheet image={IMAGE} onClose={() => {}} check={check} />);
    });
    expect(document.body.textContent).toContain("Tailor can fix");
    await act(async () => {
      root?.render(
        <TailorCheckSheet
          image={IMAGE}
          onClose={() => {}}
          check={check}
          prepare={async () => ({ ok: false, error: "Couldn't read that photo. Try a JPEG." })}
        />,
      );
    });
    const input = document.querySelector('input[aria-label="Choose from Photos"]') as HTMLInputElement;
    const file = new File([new Uint8Array([1, 2, 3])], "mirror.jpg", { type: "image/jpeg" });
    await act(async () => {
      Object.defineProperty(input, "files", { value: [file] });
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(document.body.textContent).toContain("Couldn't read that photo. Try a JPEG.");
    expect(document.body.textContent).not.toContain("Tailor can fix");
    expect(document.querySelector("[data-tailor-result]")).toBeNull();
  });

  it("print CSS pins the ticket to the viewport", () => {
    const css = readFileSync(resolve("src/styles.css"), "utf8");
    const start = css.indexOf("[data-tailor-print] {");
    const block = css.slice(start, css.indexOf("}", start) + 1);
    expect(block).toContain("position: fixed");
    expect(block).toContain("inset: 0");
    expect(block).not.toMatch(/position:\s*absolute/);
  });
});
