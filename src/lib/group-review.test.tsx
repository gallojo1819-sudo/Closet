/**
 * @vitest-environment happy-dom
 *
 * The group review grid. Dropping a card changes the add count. Nothing is saved
 * until Add. Cancel saves nothing. Tags from the scan are already on the cards.
 */
import { act } from "react";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GroupReview } from "@/components/add/group-review";
import { parseGroupScan } from "@/lib/group-scan";
import type { GroupCard } from "@/lib/group-upload";

vi.mock("@/lib/ai", () => ({
  classifyScan: vi.fn(),
  describeCover: vi.fn(),
  printGarment: vi.fn(),
  readAiStatus: vi.fn(async () => ({ print: false, chat: false })),
  recolorCover: vi.fn(),
  scanGroup: vi.fn(),
  tagGarment: vi.fn(),
}));

const calls = { tagGarment: 0, printGarment: 0, add: 0 };

function fiveCards(): GroupCard[] {
  const parsed = parseGroupScan(
    JSON.stringify({
      items: [1, 2, 3, 4, 5].map((n) => ({
        box: { x: 0.02 + ((n - 1) % 3) * 0.33, y: n < 4 ? 0.02 : 0.52, w: 0.28, h: 0.4 },
        name: `Navy knit ${n}`,
        category: "top",
        subtype: "knit",
        colors: ["navy"],
        material: "wool",
        fit: "regular",
        count: 1,
        overlaps: n === 2,
      })),
    }),
  );
  return parsed.items.map((item, index) => ({
    index,
    item,
    cutout: "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
    original: `crop:${index}`,
    kept: true,
    failed: false,
  }));
}

describe("group review", () => {
  let root: Root | null = null;

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    root = null;
    document.body.innerHTML = "";
  });

  it("shows five cards, drops one, and adds four with the scanned tags", async () => {
    calls.add = 0;
    calls.tagGarment = 0;
    calls.printGarment = 0;
    const saved: GroupCard[] = [];
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        <GroupReview
          cards={fiveCards()}
          onAdd={(kept) => {
            calls.add += 1;
            saved.push(...kept);
          }}
          onCancel={() => {
            calls.add = -1;
          }}
        />,
      );
    });

    const markup = document.body.textContent ?? "";
    expect(markup).toContain("These pieces");
    expect(markup).toContain("Nothing is saved until you add them.");
    expect(markup).toContain("Add 5 pieces");
    expect(markup).toContain("Cancel");
    expect(document.querySelectorAll("[data-group-card]")).toHaveLength(5);
    expect(calls.add).toBe(0);

    const first = document.querySelector('[data-group-card="0"]');
    const name = first?.querySelector<HTMLInputElement>('input[aria-label="Name"]');
    expect(name?.value).toBe("Navy knit 1");
    expect(first?.querySelector('[data-type-category="top"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(first?.querySelector('[data-type-subtype="knit"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(first?.querySelector("[data-group-tags]")?.textContent).toContain("wool");
    expect(first?.querySelector("[data-group-tags]")?.textContent).toContain("navy");
    expect(first?.querySelector("img")?.getAttribute("src")).toContain("data:image/gif");
    expect(first?.querySelector("[data-group-keep]")?.textContent).toBe("Keep");

    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-group-keep="1"]')?.click();
    });
    expect(document.querySelector("[data-group-add]")?.textContent).toBe("Add 4 pieces");
    expect(document.querySelector('[data-group-keep="1"]')?.textContent).toBe("Drop");
    expect(calls.add).toBe(0);

    await act(async () => {
      first?.querySelector<HTMLButtonElement>('[data-type-category="bottom"]')?.click();
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-group-add]")?.click();
    });
    expect(calls.add).toBe(1);
    expect(calls.tagGarment).toBe(0);
    expect(calls.printGarment).toBe(0);
    expect(saved).toHaveLength(4);
    expect(saved.some((card) => card.item.name === "Navy knit 2")).toBe(false);
    expect(saved[0]?.item.name).toBe("Navy knit 1");
    expect(saved[0]?.item.category).toBe("bottom");
    expect(saved[0]?.manualFields).toEqual(["category", "subtype"]);
    expect(saved[0]?.item.colors).toEqual(["navy"]);
    expect(saved[0]?.item.material).toBe("wool");
    expect(markup).not.toMatch(/grok|xai|fashn|photoroom/i);
  });

  it("Cancel does not add", async () => {
    let added = 0;
    let cancelled = 0;
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        <GroupReview cards={fiveCards()} onAdd={() => (added += 1)} onCancel={() => (cancelled += 1)} />,
      );
    });
    await act(async () => {
      document.querySelector<HTMLButtonElement>("[data-group-cancel]")?.click();
    });
    expect(cancelled).toBe(1);
    expect(added).toBe(0);
  });

  it("a failed cut stays on the review, dropped, with the plain crop", async () => {
    const cards = fiveCards();
    cards[2] = { ...cards[2]!, failed: true, kept: false, cutout: "", original: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" };
    const host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    let retried = -1;
    await act(async () => {
      root?.render(
        <GroupReview
          cards={cards}
          onAdd={() => {}}
          onCancel={() => {}}
          onRetry={(index) => {
            retried = index;
          }}
        />,
      );
    });
    expect(document.body.textContent).toContain("Couldn't cut this one out. Add it anyway or drop it.");
    expect(document.body.textContent).toContain("4 of 5 pieces were cut out.");
    expect(document.body.textContent).toContain("Retry cut");
    expect(document.querySelector("[data-group-add]")?.textContent).toBe("Add 4 pieces");
    expect(document.querySelector('[data-group-card="2"] img')?.getAttribute("src")).toContain("data:image/gif");
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-group-retry="2"]')?.click();
    });
    expect(retried).toBe(2);
  });
});
