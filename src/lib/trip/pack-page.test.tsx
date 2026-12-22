import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("pack page", () => {
  it("asks for a top, a bottom and shoes when the closet cannot dress", () => {
    const page = readFileSync(new URL("../../components/trip/pack-page.tsx", import.meta.url), "utf8");
    expect(page).toContain("Add at least a top, a bottom and shoes to plan a trip.");
    expect(page).toContain("Add a dress or jumpsuit — or a top and bottom — plus shoes to plan a trip.");
    expect(page).toContain('to="/add"');
    expect(page).not.toMatch(/HOUSE_LABEL|score|rating|shop/i);
  });

  it("the pack route sits in the shell and the page copy has no house names or shopping links", () => {
    const route = readFileSync(new URL("../../routes/pack.tsx", import.meta.url), "utf8");
    const page = readFileSync(new URL("../../components/trip/pack-page.tsx", import.meta.url), "utf8");
    const shell = readFileSync(new URL("../../components/shell/app-shell.tsx", import.meta.url), "utf8");
    const root = readFileSync(new URL("../../routes/__root.tsx", import.meta.url), "utf8");
    const nav = readFileSync(new URL("../../components/shell/top-bar.tsx", import.meta.url), "utf8");
    const bottom = readFileSync(new URL("../../components/shell/bottom-nav.tsx", import.meta.url), "utf8");
    expect(route).toContain('createFileRoute("/pack")');
    expect(root).toContain("AppShell");
    expect(shell).toContain("BetaClosedGate");
    expect(nav).toContain('to: "/pack"');
    expect(bottom).toContain("grid-cols-4");
    expect(bottom).not.toContain("/pack");
    expect(page).not.toContain("HOUSE_LABEL");
    expect(page).not.toMatch(/https?:\/\//);
    expect(page).not.toMatch(/\b(score|rating)\b/i);
  });
});
