/**
 * @vitest-environment happy-dom
 *
 * The Check my fit button and sheet. The model is mocked. No photo is stored.
 */
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CheckMyFitButton } from "@/components/check-my-fit/check-my-fit-button";
import { patchAccount } from "@/lib/cloud/account";
import { CheckMyFitResult } from "@/components/check-my-fit/check-my-fit-result";
import { CheckMyFitSheet } from "@/components/check-my-fit/check-my-fit-sheet";
import { extractVideoFrames } from "@/lib/check-my-fit/video-frames";
import { useCloset } from "@/lib/store";
import { CHECK_FIT_LOADING_TEXT } from "../outfit-check-copy.ts";
import { unmatchedLine } from "../outfit-check-copy.ts";
import type { Garment } from "../types.ts";
import type { CheckOutfitInput, CheckOutfitResult } from "./check-outfit.ts";

vi.mock("@/lib/outfit-check-ask", () => ({
  checkOutfit: vi.fn(),
}));

vi.mock("@/components/closet/overlay", () => ({
  Overlay: ({ children }: { children: ReactNode }) => <div data-overlay>{children}</div>,
}));

vi.mock("@/components/closet/gimg", () => ({
  GarmentImg: ({ garment }: { garment: { id: string } }) => <span data-plate={garment.id} />,
}));

const tryOn = vi.hoisted(() => ({
  ensureLookOnMe: vi.fn(),
  openRefPhotoDialog: vi.fn(),
}));

vi.mock("@/components/closet/on-me", () => ({
  ensureLookOnMe: tryOn.ensureLookOnMe,
  ON_ME_BUSY_SHORT: "Dressing you…",
  ON_ME_TRYON_CLIENT_MS: 150000,
  onMeErrorText: (msg: string) => msg,
}));

vi.mock("@/components/shell/top-bar", () => ({
  openRefPhotoDialog: tryOn.openRefPhotoDialog,
}));

vi.mock("@/lib/check-my-fit/video-frames", () => ({
  extractVideoFrames: vi.fn(),
}));

function piece(id: string, name: string, category: Garment["category"] = "top"): Garment {
  return {
    id,
    name,
    category,
    subtype: "shirt",
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 2,
    seasons: [],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    wornOn: [],
    archived: false,
    createdAt: "2026-10-01T00:00:00.000Z",
  };
}

const IMAGE = "data:image/jpeg;base64,QUJD";

describe("check my fit sheet", () => {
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
    useCloset.setState({ refPhoto: null });
    tryOn.ensureLookOnMe.mockReset();
    tryOn.openRefPhotoDialog.mockReset();
  });

  it("the button is labelled Check my fit and carries a camera icon", () => {
    const markup = renderToStaticMarkup(<CheckMyFitButton auth="in" />);
    expect(markup).toContain("Check my fit");
    expect(markup).toContain("data-check-my-fit");
    expect(markup).toContain("min-h-[44px]");
    expect(markup).toContain("<svg");
    const src = readFileSync(resolve("src/components/check-my-fit/check-my-fit-button.tsx"), "utf8");
    expect(src).toContain("Camera");
    expect(src).toContain('mode="fit"');
  });

  it("the sheet offers both photo inputs and the four sections", () => {
    const sheet = readFileSync(resolve("src/components/check-my-fit/check-my-fit-sheet.tsx"), "utf8");
    const today = readFileSync(resolve("src/routes/index.tsx"), "utf8");
    const book = readFileSync(resolve("src/routes/lookbook.tsx"), "utf8");
    expect(sheet).toContain("Take photo");
    expect(sheet).toContain("Choose from Photos");
    expect(sheet).toContain("Upload short video");
    expect(sheet).toContain('accept="video/*"');
    expect(sheet).toContain("PhotoSourceInputs");
    expect(sheet).toContain("CHECK_FIT_LOADING_TEXT");
    expect(sheet).toContain('mode = "fit"');
    const copy = readFileSync(resolve("src/lib/outfit-check-copy.ts"), "utf8");
    expect(copy).toContain(CHECK_FIT_LOADING_TEXT);
    expect(today).toContain("<CheckMyFitButton");
    expect(book).toContain("<CheckMyFitButton");
    const owned = piece("g_keep", "Navy oxford");
    const swap = piece("g_in", "Blue oxford");
    const markup = renderToStaticMarkup(
      <CheckMyFitResult
        image={IMAGE}
        pieces={[owned]}
        pool={[owned, swap]}
        unmatched={["green quilted vest"]}
        hardMiss="Linen with flannel."
        report={{
          works: ["The navy reads as one colour."],
          layering: ["The hem sits under the jacket."],
          fit: ["Half-tuck the shirt."],
          elevate: ["Wear the vest open."],
          swaps: [{ outId: owned.id, inId: swap.id }],
        }}
      />,
    );
    expect(markup).toContain("What works");
    expect(markup).toContain("Layering");
    expect(markup).toContain("Fit &amp; proportion");
    expect(markup).toContain("How to elevate it");
    expect(markup).toContain("data-fit-unmatched");
    expect(markup).toContain("green quilted vest");
    expect(markup).toContain("couldn");
    expect(unmatchedLine("green quilted vest")).toMatch(/couldn't find the green quilted vest/i);
    expect(unmatchedLine("green quilted vest")).not.toMatch(/\bbuy\b/i);
    expect(markup).toContain("Linen with flannel.");
    expect(markup).toContain('data-fit-swap="g_in"');
    expect(markup).toContain("data-plate=\"g_keep\"");
    expect(markup).not.toMatch(/\bbuy\b/i);
  });

  it("a prepared photo checks in fit mode with no occasion chip selected", async () => {
    const calls: CheckOutfitInput[] = [];
    const result: CheckOutfitResult = {
      ok: true,
      text: "Fine",
      garmentIds: [],
      occasion: "weekend",
      unmatched: [],
      report: {
        works: ["The colours balance."],
        layering: ["No layer to move."],
        fit: ["The photo doesn't show the break."],
        elevate: ["Leave it."],
        swaps: [],
      },
    };
    let release: (value: CheckOutfitResult) => void = () => {};
    const pending = new Promise<CheckOutfitResult>((resolvePromise) => {
      release = resolvePromise;
    });
    const check = async (input: CheckOutfitInput) => {
      calls.push(input);
      return pending;
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<CheckMyFitSheet mode="fit" image={IMAGE} onClose={() => {}} check={check} />);
    });
    expect(document.body.textContent).toContain(CHECK_FIT_LOADING_TEXT);
    await act(async () => {
      release(result);
      await pending;
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.mode).toBe("fit");
    expect(calls[0]?.wearContext).toBeUndefined();
    expect(calls[0]?.image).toBe(IMAGE);
    expect(document.body.textContent).toContain("What works");
    expect(document.body.textContent).toContain("The colours balance.");
    const pressed = [...document.querySelectorAll("[data-fit-chip]")].map((node) => node.getAttribute("aria-pressed"));
    expect(pressed).toEqual(["false", "false", "false", "false"]);
  });

  it("a short video shows Checking your fit while frames extract, then sends every frame", async () => {
    const frames = ["data:image/jpeg;base64,QQ==", "data:image/jpeg;base64,Qg==", "data:image/jpeg;base64,Qw=="];
    let releaseExtract: (value: { ok: true; frames: string[] }) => void = () => {};
    vi.mocked(extractVideoFrames).mockImplementation(
      () =>
        new Promise((resolve) => {
          releaseExtract = resolve;
        }),
    );
    const calls: CheckOutfitInput[] = [];
    const result: CheckOutfitResult = {
      ok: true,
      text: "Fine",
      garmentIds: [],
      occasion: "weekend",
      unmatched: [],
      hasPerson: true,
      report: {
        works: ["The colours balance."],
        layering: ["No layer to move."],
        fit: ["The photo doesn't show the break."],
        elevate: ["Leave it."],
        swaps: [],
        hasPerson: true,
      },
    };
    const check = async (input: CheckOutfitInput) => {
      calls.push(input);
      return result;
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<CheckMyFitSheet mode="fit" onClose={() => {}} check={check} />);
    });
    const input = document.querySelector('input[accept="video/*"]') as HTMLInputElement;
    const file = new File([new Uint8Array([1, 2, 3])], "turn.mp4", { type: "video/mp4" });
    await act(async () => {
      Object.defineProperty(input, "files", { value: [file] });
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(document.body.textContent).toContain(CHECK_FIT_LOADING_TEXT);
    expect(calls).toHaveLength(0);
    await act(async () => {
      releaseExtract({ ok: true, frames });
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.image).toBe(frames[0]);
    expect(calls[0]?.images).toEqual(frames);
    expect(document.querySelectorAll("[data-fit-frame]")).toHaveLength(3);
  });

  it("See it on me shows only for clothes-only with a wearable piece and a saved photo, and never runs on render", async () => {
    const top = piece("g_top", "Navy oxford");
    const bottom = piece("g_bot", "Grey chinos", "bottom");
    useCloset.setState({ garments: [top, bottom], refPhoto: "idb:me:ref" });
    tryOn.ensureLookOnMe.mockResolvedValue({ image: "data:image/jpeg;base64,QQ==", source: "fashn" });
    const report = {
      works: ["The colours sit together."],
      layering: ["The hem can sit over the waist."],
      fit: ["Body drape waits until these are worn."],
      elevate: ["Leave it."],
      swaps: [],
      hasPerson: false,
    };
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        <CheckMyFitResult image={IMAGE} pieces={[top, bottom]} pool={[top, bottom]} unmatched={[]} report={report} />,
      );
    });
    expect(document.body.textContent).toContain("See it on me");
    expect(tryOn.ensureLookOnMe).not.toHaveBeenCalled();
    const button = document.querySelector("[data-fit-see-on-me]") as HTMLButtonElement;
    await act(async () => {
      button.click();
    });
    expect(tryOn.ensureLookOnMe).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-fit-tryon]")).not.toBeNull();
    expect(document.body.textContent).toContain("Not saved over your photos.");
    expect(document.body.textContent).not.toMatch(/fashn/i);
  });

  it("clothes-only without a saved try-on photo offers Set your try-on photo", async () => {
    const top = piece("g_top", "Navy oxford");
    useCloset.setState({ garments: [top], refPhoto: null });
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        <CheckMyFitResult
          image={IMAGE}
          pieces={[top]}
          pool={[top]}
          unmatched={[]}
          report={{
            works: ["The navy is even."],
            layering: ["No extra layer."],
            fit: ["Body drape waits until this is worn."],
            elevate: ["Leave it."],
            swaps: [],
            hasPerson: false,
          }}
        />,
      );
    });
    expect(document.body.textContent).toContain("Set your try-on photo");
    expect(document.body.textContent).not.toContain("See it on me");
    expect(tryOn.ensureLookOnMe).not.toHaveBeenCalled();
    const button = document.querySelector("[data-fit-set-tryon]") as HTMLButtonElement;
    await act(async () => {
      button.click();
    });
    expect(tryOn.openRefPhotoDialog).toHaveBeenCalledTimes(1);
  });

  it("a worn photo does not offer See it on me", () => {
    const top = piece("g_top", "Navy oxford");
    useCloset.setState({ garments: [top], refPhoto: "idb:me:ref" });
    const markup = renderToStaticMarkup(
      <CheckMyFitResult
        image={IMAGE}
        pieces={[top]}
        pool={[top]}
        unmatched={[]}
        report={{
          works: ["The navy is even."],
          layering: ["No extra layer."],
          fit: ["The sleeve is fine."],
          elevate: ["Leave it."],
          swaps: [],
          hasPerson: true,
        }}
      />,
    );
    expect(markup).not.toContain("See it on me");
    expect(markup).not.toContain("Set your try-on photo");
    expect(tryOn.ensureLookOnMe).not.toHaveBeenCalled();
  });
});
