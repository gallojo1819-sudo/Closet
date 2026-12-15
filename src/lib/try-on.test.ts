/**
 * Dedicated try-on. Fetch is mocked. No provider is called.
 * Measured provider calls (POST /v1/run):
 *   request built at ≥1024, pass order bottom → top → outer, shoes omitted: 3
 *   missing key: 0, then the grok fallback
 *   provider error: 1, then the grok fallback
 *   cache hit: 0
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FASHN_MODEL,
  FASHN_RUN_URL,
  FASHN_STATUS_BASE,
  TRYON_EXTRAS_KIT,
  TRYON_LEGS_KIT,
  TRYON_MIN_EDGE,
  applyTryOnPasses,
  buildTryOnInputs,
  edgeForTryOn,
  tryOnCategory,
  longEdge,
  runDedicatedTryOn,
  runFashnPass,
  storeTryOnIfGuarded,
  OUTER_PASS_PROVIDER,
  PREVIEW_SOURCE,
  TRYON_FAILED_AGAIN,
  TRYON_SOURCE,
  tryOnResultNote,
  tryOnCacheToken,
  tryOnFollowup,
  tryOnOutputUrl,
  tryOnPassOrder,
  tryOnStorageKey,
  type DedicatedPiece,
  type ScaledTryOnImage,
  type TryOnKind,
  type TryOnSlot,
} from "./try-on.ts";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

type GarmentSeed = {
  id: string;
  slot: TryOnSlot;
  src: string;
  sourceLong: number;
  coverHash: string;
  category?: string;
};

const LOOK: GarmentSeed[] = [
  { id: "shoe", slot: "shoe", src: "shoe", sourceLong: 900, coverHash: "hs", category: "footwear" },
  { id: "top", slot: "top", src: "top", sourceLong: 500, coverHash: "ht", category: "top" },
  { id: "outer", slot: "outer", src: "outer", sourceLong: 1800, coverHash: "ho", category: "outerwear" },
  { id: "bottom", slot: "bottom", src: "bottom", sourceLong: 400, coverHash: "hb", category: "bottom" },
];

function scaleOf(sizes: Map<string, ScaledTryOnImage>) {
  return async (src: string, edge: number, kind: TryOnKind): Promise<ScaledTryOnImage> => {
    assert.ok(edge >= TRYON_MIN_EDGE, `${kind} ${src} asked for ${edge}`);
    const width = kind === "person" ? Math.round((edge * 3) / 4) : edge;
    const height = kind === "person" ? edge : Math.round((edge * 4) / 5);
    assert.ok(Math.max(width, height) >= TRYON_MIN_EDGE);
    const image = { dataUrl: `data:image/jpeg;base64,${kind}-${src}-${edge}`, width, height };
    sizes.set(image.dataUrl, image);
    return image;
  };
}

describe("try-on request size", () => {
  it("keeps the person between 1024 and 1536 and every garment at 1024", () => {
    assert.equal(edgeForTryOn("person", 640), 1024);
    assert.equal(edgeForTryOn("person", 1024), 1024);
    assert.equal(edgeForTryOn("person", 1400), 1400);
    assert.equal(edgeForTryOn("person", 2000), 1536);
    assert.equal(edgeForTryOn("garment", 300), 1024);
    assert.equal(edgeForTryOn("garment", 1024), 1024);
    assert.equal(edgeForTryOn("garment", 1800), 1024);
    assert.equal(tryOnCategory("bottom"), "bottoms");
    assert.equal(tryOnCategory("top", "dress"), "one-pieces");
    assert.equal(tryOnCategory("top", "top"), "tops");
    assert.equal(tryOnCategory("outer"), "tops");
    assert.equal(OUTER_PASS_PROVIDER, "fashn");
    assert.equal(tryOnResultNote(TRYON_SOURCE), "Not saved over your photos. Shoes aren't shown in this preview.");
    assert.equal(tryOnResultNote(PREVIEW_SOURCE), "Not saved over your photos.");
    assert.equal(tryOnResultNote(null).includes("Shoes"), false);
  });
});

describe("dedicated try-on passes", () => {
  it("sends the person and each garment at ≥1024, bottom then top then outer, and skips shoes", async () => {
    const sizes = new Map<string, ScaledTryOnImage>();
    const built = await buildTryOnInputs({
      personSrc: "person",
      personSourceLong: 640,
      garments: LOOK,
      scale: scaleOf(sizes),
    });
    assert.ok(longEdge(built.person) >= TRYON_MIN_EDGE);
    const posts: { model: string; garment: string; category: string; body: string }[] = [];
    let statusGets = 0;
    const fetchImpl = async (url: string, init?: RequestInit) => {
      if (url === FASHN_RUN_URL) {
        const raw = String(init?.body);
        const body = JSON.parse(raw) as {
          model_name: string;
          inputs: Record<string, unknown>;
          prompt?: unknown;
        };
        assert.equal(body.model_name, FASHN_MODEL);
        assert.equal(body.prompt, undefined);
        assert.equal(body.inputs.prompt, undefined);
        assert.equal(body.inputs.num_samples, 1);
        assert.equal(body.inputs.return_base64, true);
        assert.equal(body.inputs.output_format, "jpeg");
        assert.equal((init?.headers as { Authorization: string }).Authorization, "Bearer present");
        posts.push({
          model: String(body.inputs.model_image),
          garment: String(body.inputs.garment_image),
          category: String(body.inputs.category),
          body: raw,
        });
        return json({ id: `p${posts.length}`, error: null });
      }
      assert.equal(url.startsWith(FASHN_STATUS_BASE), true);
      statusGets += 1;
      const id = url.slice(FASHN_STATUS_BASE.length);
      return json({
        id,
        status: "completed",
        output: [`data:image/png;base64,${id}`],
        error: null,
      });
    };
    let grokCalls = 0;
    const result = await runDedicatedTryOn({
      apiKey: "present",
      person: built.person,
      pieces: built.pieces,
      refHash: "refhash",
      fetchImpl,
      grok: async () => {
        grokCalls += 1;
        return { ok: true, image: "data:image/png;base64,GROK" };
      },
    });
    assert.equal(posts.length, 3, "call count 3 = garments excluding shoes");
    assert.equal(statusGets, 3);
    assert.equal(grokCalls, 0);
    assert.equal(result.ok && result.runs, 3);
    assert.equal(result.ok && result.image, "data:image/png;base64,p3");
    assert.deepEqual(
      posts.map((post) => post.garment),
      [
        "data:image/jpeg;base64,garment-bottom-1024",
        "data:image/jpeg;base64,garment-top-1024",
        "data:image/jpeg;base64,garment-outer-1024",
      ],
    );
    assert.deepEqual(
      posts.map((post) => post.category),
      ["bottoms", "tops", "tops"],
    );
    assert.equal(posts[0]!.model, built.person.dataUrl);
    assert.equal(posts[1]!.model, "data:image/png;base64,p1");
    assert.equal(posts[2]!.model, "data:image/png;base64,p2");
    assert.equal(posts.some((post) => post.garment.includes("shoe")), false);
    const personSize = sizes.get(posts[0]!.model);
    assert.ok(personSize && longEdge(personSize) >= TRYON_MIN_EDGE);
    for (const post of posts) {
      const size = sizes.get(post.garment);
      assert.ok(size && longEdge(size) >= TRYON_MIN_EDGE, post.garment);
      assert.equal(post.body.includes("prompt"), false);
    }
    assert.deepEqual(
      tryOnPassOrder(LOOK).map((piece) => piece.id),
      ["bottom", "top", "outer"],
    );
  });

  it("falls back when the key is missing and does not call the provider", async () => {
    let fetches = 0;
    let grokCalls = 0;
    const result = await runDedicatedTryOn({
      apiKey: undefined,
      person: { dataUrl: "data:image/jpeg;base64,person", width: 768, height: 1024 },
      pieces: piecesFrom(LOOK),
      refHash: "refhash",
      fetchImpl: async () => {
        fetches += 1;
        return json({ id: "no" });
      },
      grok: async () => {
        grokCalls += 1;
        return { ok: true, image: "data:image/png;base64,GROK" };
      },
    });
    assert.equal(fetches, 0, "missing key = 0 provider calls");
    assert.equal(grokCalls, 1);
    assert.equal(result.ok && result.image, "data:image/png;base64,GROK");
    assert.equal(result.ok && result.fromCache, false);
  });

  it("falls back when the provider errors and does not keep passing garments", async () => {
    let posts = 0;
    let grokCalls = 0;
    const result = await runDedicatedTryOn({
      apiKey: "present",
      person: { dataUrl: "data:image/jpeg;base64,person", width: 768, height: 1024 },
      pieces: piecesFrom(LOOK),
      refHash: "refhash",
      fetchImpl: async (url: string) => {
        if (url === FASHN_RUN_URL) {
          posts += 1;
          return json({ error: "no" }, 500);
        }
        throw new Error(url);
      },
      grok: async () => {
        grokCalls += 1;
        return { ok: true, image: "data:image/png;base64,GROK" };
      },
    });
    assert.equal(posts, 1, "error stops after the failed pass");
    assert.equal(grokCalls, 1);
    assert.equal(result.ok && result.image, "data:image/png;base64,GROK");
  });

  it("reads a cached look with zero provider calls", async () => {
    const pieces = piecesFrom(LOOK);
    const token = tryOnCacheToken(
      "refhash",
      pieces.map((piece) => ({ id: piece.id, coverHash: piece.coverHash })),
    );
    assert.equal(tryOnStorageKey(token).startsWith("idb:tryon:v1:fashn:"), true);
    const again = tryOnCacheToken("refhash", [...pieces].reverse());
    assert.equal(again, token);
    let fetches = 0;
    let grokCalls = 0;
    const result = await runDedicatedTryOn({
      apiKey: "present",
      person: { dataUrl: "data:image/jpeg;base64,person", width: 768, height: 1024 },
      pieces,
      refHash: "refhash",
      cacheGet: async (key) => (key === tryOnStorageKey(token) ? "data:image/png;base64,CACHED" : null),
      fetchImpl: async () => {
        fetches += 1;
        return json({});
      },
      grok: async () => {
        grokCalls += 1;
        return { ok: true, image: "data:image/png;base64,GROK" };
      },
    });
    assert.equal(fetches, 0, "cache hit = 0 calls");
    assert.equal(grokCalls, 0);
    assert.equal(result.ok && result.fromCache, true);
    assert.equal(result.ok && result.runs, 0);
    assert.equal(result.ok && result.image, "data:image/png;base64,CACHED");
  });

  it("stops polling when a pass does not finish", async () => {
    let t = 0;
    let polls = 0;
    const result = await runFashnPass({
      apiKey: "present",
      modelImage: "data:image/jpeg;base64,person",
      garmentImage: "data:image/jpeg;base64,top",
      category: "tops",
      now: () => t,
      sleep: async (ms) => {
        t += ms;
      },
      pollBudgetMs: 6_000,
      pollIntervalMs: 2_000,
      fetchImpl: async (url: string) => {
        if (url === FASHN_RUN_URL) return json({ id: "slow", error: null });
        polls += 1;
        return json({ id: "slow", status: "processing", error: null });
      },
    });
    assert.equal(result.ok, false);
    assert.ok(polls >= 2 && polls < 8, `polls ${polls}`);
  });

  it("does not call the preview fallback after a later pass fails", async () => {
    let posts = 0;
    let grokCalls = 0;
    const result = await runDedicatedTryOn({
      apiKey: "present",
      person: { dataUrl: "data:image/jpeg;base64,person", width: 768, height: 1024 },
      pieces: piecesFrom(LOOK),
      refHash: "refhash",
      fetchImpl: async (url: string) => {
        if (url === FASHN_RUN_URL) {
          posts += 1;
          if (posts === 2) return json({ error: "no" }, 500);
          return json({ id: `p${posts}`, error: null });
        }
        if (url.startsWith(FASHN_STATUS_BASE)) {
          return json({
            id: "p1",
            status: "completed",
            output: ["data:image/jpeg;base64,p1"],
            error: null,
          });
        }
        throw new Error(url);
      },
      grok: async () => {
        grokCalls += 1;
        return { ok: true, image: "data:image/png;base64,GROK" };
      },
    });
    assert.equal(posts, 2, "pass 2 fails and pass 3 is not sent");
    assert.equal(grokCalls, 0, "a billed pass does not fall back");
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.error, TRYON_FAILED_AGAIN);
  });

  it("does not start another pass after the client budget aborts", async () => {
    const ctrl = new AbortController();
    let calls = 0;
    const chain = await applyTryOnPasses({
      person: { dataUrl: "data:image/jpeg;base64,person", width: 768, height: 1024 },
      passes: [
        { id: "bottom", image: { dataUrl: "data:image/jpeg;base64,b", width: 1024, height: 1024 }, category: "bottoms" },
        { id: "top", image: { dataUrl: "data:image/jpeg;base64,t", width: 1024, height: 1024 }, category: "tops" },
        { id: "outer", image: { dataUrl: "data:image/jpeg;base64,o", width: 1024, height: 1024 }, category: "tops" },
      ],
      signal: ctrl.signal,
      pass: async () => {
        calls += 1;
        ctrl.abort();
        return { ok: true, image: "data:image/jpeg;base64,ONE" };
      },
    });
    assert.equal(calls, 1, "timeout stops further passes");
    assert.equal(chain.aborted, true);
    assert.equal(chain.succeeded, 1);
    assert.equal(tryOnFollowup(chain), "stop");
    assert.equal(tryOnFollowup({ ok: false, fallback: true, aborted: false, succeeded: 0, calls: 1, error: "run" }), "grok");
  });

  it("downloads an output only from the documented CDN host", async () => {
    assert.equal(tryOnOutputUrl("https://cdn.fashn.ai/a/output_0.jpg"), "https://cdn.fashn.ai/a/output_0.jpg");
    assert.equal(tryOnOutputUrl("https://evil.example/output_0.jpg"), null);
    assert.equal(tryOnOutputUrl("http://cdn.fashn.ai/a/output_0.jpg"), null);
    let fetched = "";
    const blocked = await runFashnPass({
      apiKey: "present",
      modelImage: "data:image/jpeg;base64,person",
      garmentImage: "data:image/jpeg;base64,top",
      category: "tops",
      fetchImpl: async (url: string) => {
        if (url === FASHN_RUN_URL) return json({ id: "out1", error: null });
        if (url.startsWith(FASHN_STATUS_BASE)) {
          return json({
            id: "out1",
            status: "completed",
            output: ["https://evil.example/output_0.jpg"],
            error: null,
          });
        }
        fetched = url;
        return new Response(new Uint8Array([1]), { status: 200, headers: { "content-type": "image/jpeg" } });
      },
    });
    assert.equal(blocked.ok, false);
    assert.equal(fetched, "");
    const allowed = await runFashnPass({
      apiKey: "present",
      modelImage: "data:image/jpeg;base64,person",
      garmentImage: "data:image/jpeg;base64,top",
      category: "tops",
      fetchImpl: async (url: string) => {
        if (url === FASHN_RUN_URL) return json({ id: "out2", error: null });
        if (url.startsWith(FASHN_STATUS_BASE)) {
          return json({
            id: "out2",
            status: "completed",
            output: ["https://cdn.fashn.ai/out2/output_0.jpg"],
            error: null,
          });
        }
        assert.equal(url, "https://cdn.fashn.ai/out2/output_0.jpg");
        return new Response(new Uint8Array([9, 9]), { status: 200, headers: { "content-type": "image/jpeg" } });
      },
    });
    assert.equal(allowed.ok, true);
    if (allowed.ok) assert.match(allowed.image, /^data:image\/jpeg;base64,/);
  });
});

function piecesFrom(seeds: GarmentSeed[]): DedicatedPiece[] {
  return seeds.map((seed) => ({
    id: seed.id,
    slot: seed.slot,
    coverHash: seed.coverHash,
    category: seed.category,
    image:
      seed.slot === "shoe"
        ? { dataUrl: "", width: 0, height: 0 }
        : { dataUrl: `data:image/jpeg;base64,${seed.id}`, width: 1024, height: 1024 },
  }));
}

describe("try-on guards", () => {
  it("keeps the kit and stores nothing when a guard fails", async () => {
    let puts = 0;
    const put = async () => {
      puts += 1;
    };
    await assert.rejects(
      () => storeTryOnIfGuarded("data:image/png;base64,X", { legsOnly: true, extras: false }, put),
      new Error(TRYON_LEGS_KIT),
    );
    await assert.rejects(
      () => storeTryOnIfGuarded("data:image/png;base64,X", { legsOnly: false, extras: true }, put),
      new Error(TRYON_EXTRAS_KIT),
    );
    assert.equal(puts, 0);
    const kept = await storeTryOnIfGuarded("data:image/png;base64,OK", { legsOnly: false, extras: false }, put);
    assert.equal(kept, "data:image/png;base64,OK");
    assert.equal(puts, 1);
  });

  it("dressLook still runs both guards before it returns, and the cache write is not a garment", () => {
    const onMe = readFileSync(new URL("../components/closet/on-me.tsx", import.meta.url), "utf8");
    const sheet = readFileSync(new URL("../components/closet/look-sheet.tsx", import.meta.url), "utf8");
    const dress = onMe.slice(onMe.indexOf("export async function dressLook"), onMe.indexOf("export async function isLegsOnlyBody"));
    assert.ok(dress.indexOf("plan.blocked") < dress.indexOf("onMePass"));
    assert.ok(dress.indexOf("cutoutsForOnYou") < dress.indexOf("onMePass"));
    assert.ok(dress.includes("loadCleanestTryOnBlob"));
    assert.equal(dress.includes("loadPlateCovers"), false);
    assert.equal(dress.includes("onMePreview"), false);
    assert.equal(dress.includes("loadLookCovers"), false);
    assert.equal(dress.includes("imageSrc"), false);
    assert.ok(dress.includes("tryOnPass"));
    assert.ok(dress.includes("isLegsOnlyBody"));
    assert.ok(dress.includes("inventedExtras"));
    assert.ok(dress.indexOf("refuseUnguardedTryOn") < dress.lastIndexOf("return { image"));
    assert.ok(dress.indexOf("tryOnPassOrder") < dress.indexOf("onMePass"));
    const ensure = onMe.slice(onMe.indexOf("export async function ensureLookOnMe"), onMe.indexOf("export function queueLookOnMe"));
    assert.ok(ensure.indexOf("getImage") < ensure.indexOf("dressLook"));
    assert.ok(ensure.indexOf("dressLook") < ensure.indexOf("putImage"));
    assert.equal(ensure.includes("updateGarment"), false);
    assert.equal(ensure.includes("setRefPhoto"), false);
    assert.equal(ensure.includes("imageKey("), false);
    assert.match(ensure, /putImage\(writeKey/);
    for (const src of [onMe, sheet]) {
      assert.equal(/fashn|kling|fal\.ai|photoroom/i.test(src), false, src.slice(0, 80));
      assert.equal(src.includes("data-try-on-use"), false);
      assert.match(src, /Try again/);
      assert.match(src, /tryOnResultNote/);
      assert.match(src, /TRYON_PRIVACY_NOTE/);
    }
    const planner = readFileSync(new URL("./try-on.ts", import.meta.url), "utf8");
    assert.equal(planner.includes("console."), false);
    assert.match(planner, /Shoes aren't shown in this preview\./);
    assert.match(planner, /Your photo is sent to our try-on service to make this preview\./);
    assert.match(planner, /output_format: "jpeg"/);
  });
});
