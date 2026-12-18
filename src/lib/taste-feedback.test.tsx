/**
 * @vitest-environment happy-dom
 *
 * Explicit like / dislike buttons. Skip, Wear, Save and Re-dress write nothing.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CheckMyFitButton } from "@/components/check-my-fit/check-my-fit-button";

const CHECK_MY_FIT_SIGN_IN = "Sign in to check my fit";
import { TasteButtons } from "@/components/closet/taste-buttons";
import { patchAccount } from "@/lib/cloud/account";
import { useCloset } from "@/lib/store";
import { emptyTaste } from "@/lib/taste";
import type { Garment } from "@/lib/types";

function piece(id: string, name: string, category: Garment["category"], subtype: string): Garment {
  return {
    id,
    name,
    category,
    subtype,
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

const PIECES = [
  piece("g_ox", "Navy oxford", "top", "oxford"),
  piece("g_chino", "Khaki chinos", "bottom", "chino"),
  piece("g_loafer", "Brown loafers", "footwear", "loafer"),
];

describe("taste feedback buttons", () => {
  let root: Root | null = null;
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    useCloset.setState({ taste: emptyTaste() });
    patchAccount({ pending: false, user: { id: "user-1", email: null } });
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    document.body.innerHTML = "";
    patchAccount({ pending: true, user: null });
  });

  it("tapping I like this writes feedback, and tapping again undoes it", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(<TasteButtons id="look_today" ids={PIECES.map((g) => g.id)} source="today" pieces={PIECES} />);
    });
    const like = document.querySelector("[data-taste-like]") as HTMLButtonElement;
    await act(async () => {
      like.click();
    });
    expect(useCloset.getState().taste.feedback).toHaveLength(1);
    expect(useCloset.getState().taste.feedback?.[0]?.signal).toBe("like");
    expect(useCloset.getState().taste.feedback?.[0]?.source).toBe("today");
    await act(async () => {
      like.click();
    });
    expect(useCloset.getState().taste.feedback).toHaveLength(1);
    expect(useCloset.getState().taste.feedback?.[0]?.signal).toBe("cleared");
  });

  it("only the explicit buttons write feedback; Skip, Wear, Save, Re-dress and typed no do not", () => {
    const today = readFileSync(resolve("src/routes/index.tsx"), "utf8");
    const book = readFileSync(resolve("src/routes/lookbook.tsx"), "utf8");
    const store = readFileSync(resolve("src/lib/store.ts"), "utf8");
    const dock = readFileSync(resolve("src/components/shell/stylist-dock.tsx"), "utf8");
    expect(today).toContain('source="today"');
    expect(book).toContain('source="lookbook"');
    expect(today).toContain("TasteButtons");
    expect(book).toContain("TasteButtons");
    const skip = store.slice(store.indexOf("skipDrop:"), store.indexOf("saveLook:"));
    expect(skip).not.toContain("recordFeedback");
    expect(skip).not.toContain("setTaste");
    const wear = store.slice(store.indexOf("wearToday:"), store.indexOf("skipDrop:"));
    expect(wear).not.toContain("recordFeedback");
    const save = store.slice(store.indexOf("saveLook:"), store.indexOf("removeLook:"));
    expect(save).not.toContain("recordFeedback");
    expect(today.slice(today.indexOf("skipDrop()"), today.indexOf("skipDrop()") + 120)).not.toContain("TasteButtons");
    expect(book.slice(book.indexOf("data-redress"), book.indexOf("data-redress") + 500)).not.toContain("recordFeedback");
    const send = dock.slice(dock.indexOf("const send"), dock.indexOf("const wearDraft"));
    expect(send).not.toContain("recordFeedback");
    const result = readFileSync(resolve("src/components/check-my-fit/check-my-fit-result.tsx"), "utf8");
    expect(result).toContain('source="check_fit"');
    expect(result).toContain('source="swap"');
  });

  it("signed out gates Check my fit, and the sheet header names it once", () => {
    patchAccount({ pending: false, user: null });
    const signedOut = renderToStaticMarkup(<CheckMyFitButton auth="out" />);
    expect(signedOut).toContain(CHECK_MY_FIT_SIGN_IN);
    expect(signedOut).toContain("disabled");
    expect(signedOut).not.toContain("data-check-my-fit=");
    const sheet = readFileSync(resolve("src/components/check-my-fit/check-my-fit-sheet.tsx"), "utf8");
    expect(sheet.match(/Check my fit/g)?.length).toBe(1);
    const today = readFileSync(resolve("src/routes/index.tsx"), "utf8");
    const book = readFileSync(resolve("src/routes/lookbook.tsx"), "utf8");
    expect(today).toContain("<CheckMyFitButton");
    expect(book).toContain("<CheckMyFitButton");
  });
});
