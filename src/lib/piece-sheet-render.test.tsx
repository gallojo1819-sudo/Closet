import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GarmentDetailSheet } from "@/components/closet/detail";
import { liveSnapshot } from "./__fixtures__/snapshot.ts";
import { shownFit } from "./fit-tag.ts";
import { oversizedOf } from "./stylist/oversized.ts";
import { derivedCategory } from "./garment-category.ts";
import { NEW_PIECE_NAME } from "./ingest.ts";
import type { Garment } from "./types.ts";

function piece(partial: Partial<Garment> & Pick<Garment, "id" | "name" | "category">): Garment {
  return {
    subtype: "",
    colors: [],
    material: "",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 3,
    seasons: [],
    imageSrc: "",
    cutoutSrc: "",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-10-23T16:40:00.000Z",
    ...partial,
  };
}

function selectedCategory(markup: string): string {
  const current = markup.match(/data-type-current="([^"]*)"/);
  return current?.[1] ?? "";
}

describe("piece sheet markup", () => {
  it("shows the stored category, including when the notes say loafers", () => {
    const g = piece({
      id: "g_jih4sve2486d",
      name: NEW_PIECE_NAME,
      category: "other",
      notes: "Brown suede horsebit loafers",
    });
    expect(derivedCategory(g)).toBe("footwear");
    const markup = renderToStaticMarkup(<GarmentDetailSheet garment={g} onClose={() => {}} />);
    expect(selectedCategory(markup)).toBe("other");
    expect(markup).toContain("Looks like: footwear — tap to set");
    expect(markup).toContain("Use as name?");
    expect(markup).toContain(">Name<");
    expect(markup).toContain('aria-label="Name"');
    expect(markup).toContain("autofocus");
    expect(markup).not.toContain("Remove this piece?");
    expect(markup.indexOf("data-sheet-actions")).toBeLessThan(markup.indexOf("data-remove-piece"));
    expect(markup.slice(markup.indexOf("data-sheet-actions"), markup.indexOf("data-remove-piece"))).not.toContain(
      ">Remove<",
    );
  });

  it("every stored other in the snapshot renders that stored category", () => {
    const others = liveSnapshot.filter((g) => g.category === "other");
    expect(others.length).toBeGreaterThan(0);
    for (const g of others) {
      const markup = renderToStaticMarkup(<GarmentDetailSheet garment={g} onClose={() => {}} />);
      expect(selectedCategory(markup), g.id).toBe(g.category);
    }
  });

  it("a named piece does not focus the title, and the inputs show the stored name", () => {
    const g = piece({ id: "g_named", name: "Navy oxford", category: "top", subtype: "oxford" });
    const markup = renderToStaticMarkup(<GarmentDetailSheet garment={g} onClose={() => {}} />);
    expect(markup).toContain('value="Navy oxford"');
    expect(markup).toMatch(/data-type-subtype="oxford"[^>]*aria-pressed="true"/);
    expect(markup).not.toContain("autofocus");
    const renamed = { ...g, name: "Blue oxford", subtype: "shirt" };
    const next = renderToStaticMarkup(<GarmentDetailSheet garment={renamed} onClose={() => {}} />);
    expect(next).toContain('value="Blue oxford"');
    expect(next).toMatch(/data-type-subtype="shirt"[^>]*aria-pressed="true"/);
  });

  it("the sheet wires category, notes, and remove through the shared helpers", () => {
    const src = readFileSync(new URL("../components/closet/detail.tsx", import.meta.url), "utf8");
    expect(src).toContain("categoryWrite(");
    expect(src).toContain("notesBlurPlan(");
    expect(src).toContain("removeTap(false)");
    expect(src).toContain("removeTap(true)");
    expect(src).toContain("shownField(");
    expect(src).not.toContain("value={derivedCategory(garment)}");
  });

  it("shows the fit chip for a default oversized top and has no separate Oversized on/off row", () => {
    const navy = liveSnapshot.find((g) => g.id === "g_d1awqw83gd3c");
    const chore = liveSnapshot.find((g) => g.id === "g_8qqqzpwxuwti");
    const bottom = liveSnapshot.find((g) => g.category === "bottom");
    expect(navy && chore && bottom).toBeTruthy();
    const pressed = (markup: string, value: string) => {
      const tag = markup.match(new RegExp(`<button[^>]*data-fit-value="${value}"[^>]*>`));
      expect(tag, value).toBeTruthy();
      return tag![0]!.includes('aria-pressed="true"');
    };
    const navyMarkup = renderToStaticMarkup(<GarmentDetailSheet garment={navy!} onClose={() => {}} />);
    expect(navyMarkup).not.toContain("data-oversized-row");
    expect(navyMarkup).toContain(">Oversized<");
    expect(pressed(navyMarkup, shownFit(navy!))).toBe(true);
    const seeded = piece({ id: "g_d1awqw83gd3c", name: "navy sweater", category: "top", subtype: "sweater" });
    const seededMarkup = renderToStaticMarkup(<GarmentDetailSheet garment={seeded} onClose={() => {}} />);
    expect(oversizedOf(seeded)).toBe(true);
    expect(pressed(seededMarkup, "oversized")).toBe(true);
    const choreMarkup = renderToStaticMarkup(<GarmentDetailSheet garment={chore!} onClose={() => {}} />);
    expect(choreMarkup).not.toContain("data-oversized-row");
    expect(pressed(choreMarkup, shownFit(chore!))).toBe(true);
    const fresh = piece({ id: "g_new", name: "New piece", category: "top", subtype: "shirt" });
    const freshMarkup = renderToStaticMarkup(<GarmentDetailSheet garment={fresh} onClose={() => {}} />);
    expect(oversizedOf(fresh)).toBe(false);
    expect(pressed(freshMarkup, "regular")).toBe(true);
    const bottomMarkup = renderToStaticMarkup(<GarmentDetailSheet garment={bottom!} onClose={() => {}} />);
    expect(bottomMarkup).not.toContain("data-oversized-row");
    expect(bottomMarkup).toContain("data-fit-row");
  });
});
