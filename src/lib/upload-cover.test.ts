import { register } from "node:module";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

register(new URL("../../scripts/ts-ext.mjs", import.meta.url), { parentURL: import.meta.url });

const { fetchPackshot, hostnameBlocked, isPrivateAddress, PACKSHOT_MAX_BYTES, urlSafeToFetch } = await import(
  "./packshot-fetch.ts"
);
const { autoMatchUploadCover, resetUploadCoverRuns, runMatch } = await import("./upload-cover.ts");
const { useCloset } = await import("./store.ts");
const { persistGate } = await import("./store-persist.ts");
const { cleanUpWanted, setCleanUpWanted } = await import("./clean-up.ts");
const { UNBRANDED_SUEDE_ID } = await import("./packshot.ts");
import type { Garment } from "./types.ts";

const JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==",
  "base64",
);

function garment(partial: Partial<Garment> & Pick<Garment, "id" | "name">): Garment {
  return {
    category: "outerwear",
    subtype: "jacket",
    colors: ["navy"],
    material: "cotton",
    brand: "",
    notes: "",
    formality: 3,
    warmth: 3,
    seasons: [],
    imageSrc: "data:image/jpeg;base64,aa",
    cutoutSrc: "idb:x:c",
    imageSource: "photo",
    matteQuality: "ok",
    demo: false,
    archived: false,
    wornOn: [],
    createdAt: "2026-12-21T12:00:00.000Z",
    ...partial,
  };
}

function jpegResponse(status = 200, headers: Record<string, string> = { "content-type": "image/jpeg" }) {
  const bytes = new Uint8Array(JPEG);
  return {
    status,
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? headers[k] ?? null },
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }),
    arrayBuffer: async () => JPEG.buffer.slice(JPEG.byteOffset, JPEG.byteOffset + JPEG.byteLength),
  } as unknown as Response;
}

describe("fetchPackshot SSRF", () => {
  it("refuses http, loopback, link-local, and a redirect onto a private hop", async () => {
    assert.equal(await urlSafeToFetch("http://example.com/a.jpg"), null);
    assert.equal(hostnameBlocked("127.0.0.1"), true);
    assert.equal(isPrivateAddress("169.254.169.254"), true);
    assert.equal(await urlSafeToFetch("https://127.0.0.1/a.jpg"), null);
    assert.equal(await urlSafeToFetch("https://169.254.169.254/latest"), null);

    const hops: string[] = [];
    const got = await fetchPackshot("https://cdn.example/photo.jpg", {
      resolve: async (host) => {
        if (host === "cdn.example") return ["1.1.1.1"];
        if (host === "10.0.0.8") return ["10.0.0.8"];
        return ["1.1.1.1"];
      },
      fetchFn: async (url) => {
        hops.push(url);
        if (url.includes("cdn.example")) {
          return {
            status: 302,
            headers: { get: (k: string) => (k.toLowerCase() === "location" ? "https://10.0.0.8/secret.jpg" : null) },
            arrayBuffer: async () => new ArrayBuffer(0),
          } as unknown as Response;
        }
        return jpegResponse();
      },
    });
    assert.equal(got, null);
    assert.equal(hops.some((u) => u.includes("10.0.0.8")), false);
  });

  it("refuses hex-mapped IPv6 loopback and metadata, and every IP literal", async () => {
    assert.equal(await urlSafeToFetch("https://[::ffff:127.0.0.1]/img.jpg"), null);
    assert.equal(await urlSafeToFetch("https://[::ffff:169.254.169.254]/latest/meta-data/"), null);
    assert.equal(hostnameBlocked("[::ffff:7f00:1]"), true);
    assert.equal(hostnameBlocked("[::ffff:a9fe:a9fe]"), true);
    assert.equal(isPrivateAddress("::ffff:7f00:1"), true);
    assert.equal(isPrivateAddress("::ffff:a9fe:a9fe"), true);
    assert.equal(await urlSafeToFetch("https://1.1.1.1/img.jpg"), null);
    assert.equal(hostnameBlocked("1.1.1.1"), true);
  });

  it("rejects an oversized streamed body without buffering past the cap", async () => {
    let pulled = 0;
    const chunk = new Uint8Array(64 * 1024);
    const got = await fetchPackshot("https://cdn.example/huge.jpg", {
      resolve: async () => ["1.1.1.1"],
      fetchFn: async () =>
        ({
          status: 200,
          headers: {
            get: (k: string) => (k.toLowerCase() === "content-type" ? "image/jpeg" : null),
          },
          body: new ReadableStream({
            pull(controller) {
              pulled += chunk.byteLength;
              controller.enqueue(chunk);
              if (pulled > PACKSHOT_MAX_BYTES + chunk.byteLength * 8) controller.close();
            },
          }),
        }) as unknown as Response,
    });
    assert.equal(got, null);
    assert.ok(pulled > PACKSHOT_MAX_BYTES, `pulled ${pulled}`);
    assert.ok(pulled <= PACKSHOT_MAX_BYTES + chunk.byteLength * 2, `pulled ${pulled}`);
  });

  it("rejects Content-Length over the cap before reading the body", async () => {
    let reads = 0;
    const got = await fetchPackshot("https://cdn.example/huge.jpg", {
      resolve: async () => ["1.1.1.1"],
      fetchFn: async () =>
        ({
          status: 200,
          headers: {
            get: (k: string) => {
              const key = k.toLowerCase();
              if (key === "content-type") return "image/jpeg";
              if (key === "content-length") return String(PACKSHOT_MAX_BYTES + 1);
              return null;
            },
          },
          body: {
            cancel: async () => {},
            getReader: () => {
              reads += 1;
              return {
                read: async () => ({ done: true, value: undefined }),
                cancel: async () => {},
              };
            },
          },
        }) as unknown as Response,
    });
    assert.equal(got, null);
    assert.equal(reads, 0);
  });
});

describe("autoMatchUploadCover", () => {
  it("a passing match writes the official cover and leaves the original", async () => {
    assert.equal(persistGate.open, false);
    resetUploadCoverRuns();
    const row = garment({ id: "g_match", name: "Navy jacket" });
    const prev = useCloset.getState().garments;
    useCloset.setState({ garments: [row] });
    try {
      autoMatchUploadCover(row.id, {
        waitNamed: async () => row,
        readPhoto: async () => "data:image/jpeg;base64,aa",
        match: async () => ({
          ok: true as const,
          image: `data:image/jpeg;base64,${JPEG.toString("base64")}`,
          pageUrl: "https://shop.example/jacket",
          title: "Navy jacket",
        }),
        check: async () =>
          ({ one: "yes" as const, why: "", at: "2026-12-21T12:00:00.000Z" }) as import("./single-garment.ts").SingleGarmentCheck,
        saveCover: async () => {},
      });
      await new Promise((r) => setTimeout(r, 50));
      const saved = useCloset.getState().garments.find((g) => g.id === row.id);
      assert.equal(saved?.imageSrc, row.imageSrc);
      assert.equal(saved?.imageSource, "official");
      assert.equal(saved?.productUrl, "https://shop.example/jacket");
    } finally {
      useCloset.setState({ garments: prev });
      resetUploadCoverRuns();
    }
  });

  it("timeout, quota refusal, and a model reject leave the cover unchanged", async () => {
    resetUploadCoverRuns();
    const row = garment({ id: "g_miss", name: "Navy jacket", brand: "" });
    const prev = useCloset.getState().garments;
    const cover = row.cutoutSrc;
    useCloset.setState({ garments: [row] });
    try {
      autoMatchUploadCover(row.id, {
        waitNamed: async () => row,
        readPhoto: async () => "data:image/jpeg;base64,aa",
        timeoutMs: 20,
        match: () => new Promise(() => {}),
      });
      await new Promise((r) => setTimeout(r, 60));
      assert.equal(useCloset.getState().garments[0]?.cutoutSrc, cover);

      resetUploadCoverRuns();
      autoMatchUploadCover(row.id, {
        waitNamed: async () => row,
        readPhoto: async () => "data:image/jpeg;base64,aa",
        match: async () => ({ ok: false as const }),
      });
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(useCloset.getState().garments[0]?.cutoutSrc, cover);
      assert.equal(useCloset.getState().garments[0]?.imageSource, "photo");
    } finally {
      useCloset.setState({ garments: prev });
      resetUploadCoverRuns();
    }
  });

  it("does not start a clean-up render when the toggle is off", async () => {
    const was = cleanUpWanted();
    setCleanUpWanted(false);
    resetUploadCoverRuns();
    const row = garment({ id: "g_toggle", name: "Navy jacket" });
    const prev = useCloset.getState().garments;
    useCloset.setState({ garments: [row] });
    try {
      autoMatchUploadCover(row.id, {
        waitNamed: async () => row,
        readPhoto: async () => "data:image/jpeg;base64,aa",
        match: async () => ({ ok: false as const }),
      });
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(cleanUpWanted(), false);
      assert.equal(useCloset.getState().garments[0]?.coverChoice, undefined);
    } finally {
      setCleanUpWanted(was);
      useCloset.setState({ garments: prev });
      resetUploadCoverRuns();
    }
  });

  it("skips the search when the piece is already an official cover", async () => {
    resetUploadCoverRuns();
    let called = 0;
    const row = garment({ id: "g_official", name: "Navy jacket", imageSource: "official" });
    const prev = useCloset.getState().garments;
    useCloset.setState({ garments: [row] });
    try {
      await runMatch(row.id, {
        waitNamed: async () => row,
        match: async () => {
          called += 1;
          return { ok: false as const };
        },
      });
      assert.equal(called, 0);
    } finally {
      useCloset.setState({ garments: prev });
      resetUploadCoverRuns();
    }
  });

  it("Lens miss falls back to the text path once", async () => {
    resetUploadCoverRuns();
    const row = garment({ id: "g_lens_miss", name: "Navy jacket", brand: "" });
    const prev = useCloset.getState().garments;
    useCloset.setState({ garments: [row] });
    let lensCalls = 0;
    let textCalls = 0;
    try {
      await runMatch(row.id, {
        waitNamed: async () => row,
        readPhoto: async () => "data:image/jpeg;base64,aa",
        lens: async () => {
          lensCalls += 1;
          return { ok: false as const, brands: [], reason: "miss" as const };
        },
        match: async () => {
          textCalls += 1;
          return { ok: false as const };
        },
      });
      assert.equal(lensCalls, 1);
      assert.equal(textCalls, 1);
    } finally {
      useCloset.setState({ garments: prev });
      resetUploadCoverRuns();
    }
  });

  it("never searches the unbranded suede", async () => {
    resetUploadCoverRuns();
    let called = 0;
    const row = garment({ id: UNBRANDED_SUEDE_ID, name: "Brown suede jacket", brand: "" });
    const prev = useCloset.getState().garments;
    useCloset.setState({ garments: [row] });
    try {
      autoMatchUploadCover(row.id, {
        waitNamed: async () => row,
        match: async () => {
          called += 1;
          return { ok: false as const };
        },
      });
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(called, 0);
    } finally {
      useCloset.setState({ garments: prev });
      resetUploadCoverRuns();
    }
  });
});
