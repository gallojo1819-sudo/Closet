import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LENS_UPLOAD_URL,
  dataUrlBytes,
  lensCandidates,
  lensSearchQuery,
  prepareLensUpload,
  runLensLookup,
} from "./lens-search.ts";
import { officialCoverPatch } from "./packshot.ts";
import { takeLensMonth, LENS_MONTHLY_CAP, BETA_LENS_MONTHLY_CAP } from "./auth/ai-quota.ts";

const TINY =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==";

function bigDataUrl(): string {
  const raw = Buffer.alloc(520 * 1024, 7).toString("base64");
  return `data:image/jpeg;base64,${raw}`;
}

describe("Lens request builder", () => {
  it("uploads to /image then searches google_lens visual_matches, never products", async () => {
    const calls: { url: string; method: string }[] = [];
    const fetchFn = async (url: string, init: { method: string }) => {
      calls.push({ url, method: init.method });
      if (url === LENS_UPLOAD_URL) {
        return {
          ok: true,
          json: async () => ({ image_id: "img_123" }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => ({
          visual_matches: [
            { title: "Kith wool jacket", source: "Kith", image: "https://cdn.example/a.jpg", link: "https://shop.example/buy", price: "$400" },
            { title: "Kith jacket navy", source: "Kith", image: "https://cdn.example/b.jpg", link: "https://shop.example/other", price: "$380" },
          ],
        }),
      } as Response;
    };
    const hit = await runLensLookup(TINY, { apiKey: "test-key", fetchFn });
    assert.equal(hit.ok, true);
    assert.equal(calls[0]?.method, "POST");
    assert.equal(calls[0]?.url, "https://serpapi.com/image");
    assert.equal(calls[1]?.method, "GET");
    assert.match(calls[1]?.url ?? "", /engine=google_lens/);
    assert.match(calls[1]?.url ?? "", /image_id=img_123/);
    assert.match(calls[1]?.url ?? "", /type=visual_matches/);
    assert.equal((calls[1]?.url ?? "").includes("type=products"), false);
    assert.equal((calls[1]?.url ?? "").includes("about_this_image"), false);
    if (hit.ok) {
      assert.deepEqual(hit.brands, ["Kith", "Kith"]);
      assert.equal(JSON.stringify(hit.candidates).includes("shop.example"), false);
      assert.equal(JSON.stringify(hit.candidates).includes("$400"), false);
    }
    const src = readFileSync(new URL("./lens-search.ts", import.meta.url), "utf8");
    const server = readFileSync(new URL("./lens-search.server.ts", import.meta.url), "utf8");
    assert.equal(src.includes("type=products"), false);
    assert.equal(server.includes("type=products"), false);
    assert.equal(server.includes('"products"'), false);
  });

  it("shrinks an upload over 500 KB before the POST", async () => {
    const big = bigDataUrl();
    assert.ok(dataUrlBytes(big) > 500 * 1024);
    let shrunk = 0;
    const prepared = await prepareLensUpload(big, async () => {
      shrunk += 1;
      return TINY;
    });
    assert.equal(prepared, TINY);
    assert.equal(shrunk, 1);

    let posted = 0;
    const fetchFn = async (url: string) => {
      if (url === LENS_UPLOAD_URL) posted += 1;
      if (url === LENS_UPLOAD_URL) {
        return { ok: true, json: async () => ({ image_id: "img_s" }) } as Response;
      }
      return { ok: true, json: async () => ({ visual_matches: [] }) } as Response;
    };
    await runLensLookup(big, {
      apiKey: "test-key",
      fetchFn,
      shrink: async () => TINY,
    });
    assert.equal(posted, 1);
  });

  it("a Lens miss is a miss, and candidates drop link and price", () => {
    const rows = lensCandidates([
      { title: "AMI Paris shirt", source: "AMI Paris", image: "https://cdn.example/s.jpg", link: "https://shop.example/x", price: "120" },
    ]);
    assert.equal(rows[0]?.brand, "AMI Paris");
    assert.equal("link" in (rows[0] ?? {}), false);
    assert.equal("price" in (rows[0] ?? {}), false);
    const shop = lensCandidates([
      { title: "Wool jacket navy", source: "Nordstrom", image: "https://cdn.example/n.jpg", link: "https://shop.example/n", price: "200" },
    ]);
    assert.equal(shop[0]?.brand, "");
    const named = lensCandidates([
      { title: "Rhude hoodie", source: "Rhude", image: "https://cdn.example/r.jpg" },
    ]);
    assert.equal(named[0]?.brand, "Rhude");
    assert.equal(lensSearchQuery("abc").includes("type=visual_matches"), true);
  });

  it("a Lens cover stores no page URL", () => {
    const check = { one: "yes" as const, why: "", at: "2026-12-28T00:00:00.000Z" };
    const patch = officialCoverPatch("idb:g:c", "", check as never);
    assert.equal(patch.productUrl, undefined);
    assert.equal(patch.imageSource, "official");
  });
});

describe("Lens monthly cap", () => {
  it("owner 400 and beta 60, then refuses", () => {
    assert.equal(LENS_MONTHLY_CAP, 400);
    assert.equal(BETA_LENS_MONTHLY_CAP, 60);
    const store = new Map<string, number>();
    const now = Date.UTC(2026, 11, 28);
    for (let i = 0; i < 2; i++) assert.deepEqual(takeLensMonth(store, "u", now, 2), { ok: true });
    assert.deepEqual(takeLensMonth(store, "u", now, 2), { ok: false });
  });
});
