/**
 * Phase C free try-on: photo checks, crop, request sizes, one pass per garment, prompt, guards.
 * No network. The image-edit fetch is a mock.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { CoverLoader } from "../cloud/cover.ts";
import { IMAGINE_EDIT_URL, IMAGINE_MODEL, PERSON_JPEG_Q, personTargetEdge } from "./model.ts";
import { imagineEditBody } from "./model.ts";
import {
  checkTryOnPhoto,
  expandBox,
  personBox,
  prepareTryOnPhoto,
  setTryOnPoseReader,
  STORE_HEIGHT,
  STORE_LONG_EDGE,
  STORE_QUALITY,
  STORE_WIDTH,
  TRYON_FIX,
  varianceOfLaplacian,
  type Rgba,
} from "./photo-check.ts";
import { planTryOnPasses, runTryOnPasses } from "./passes.ts";
import { readTryOnProfile, tryOnPassPrompt } from "./prompt.ts";
import { PASS_BODY_MAX_BYTES, buildTryOnRequest, passBodyBytes, smallerEdge } from "./request.ts";
import { cleanestTryOnSource, loadCleanestTryOnBlob, tryOnRenderKey } from "./sources.ts";
import {
  histogramsDrift,
  inventedWhiteFromPixels,
  legsOnlyFromPixels,
  tryOnGuardFailure,
} from "./guards.ts";

const WALL: [number, number, number] = [210, 206, 196];
const PERSON: [number, number, number] = [40, 48, 60];
const FORBIDDEN = /5[′']\s*8|\bbeard\b|\bman\b|\bwoman\b|\bmale\b|\bfemale\b/i;

function blank(width: number, height: number, rgb: [number, number, number]): Rgba {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgb[0];
    data[i + 1] = rgb[1];
    data[i + 2] = rgb[2];
    data[i + 3] = 255;
  }
  return { data, width, height };
}

function fillRect(
  image: Rgba,
  x: number,
  y: number,
  w: number,
  h: number,
  rgb: [number, number, number],
) {
  const x0 = Math.max(0, x);
  const y0 = Math.max(0, y);
  const x1 = Math.min(image.width, x + w);
  const y1 = Math.min(image.height, y + h);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) {
      const i = (yy * image.width + xx) * 4;
      image.data[i] = rgb[0];
      image.data[i + 1] = rgb[1];
      image.data[i + 2] = rgb[2];
      image.data[i + 3] = 255;
    }
  }
}

function gradient(width: number, height: number): Rgba {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const v = 90 + Math.round((80 * y) / Math.max(1, height - 1));
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

function fullBody(): Rgba {
  const image = blank(1200, 1600, WALL);
  fillRect(image, 420, 80, 360, 1440, PERSON);
  /* Near the wall colour, so it is not a second person, and still unique. */
  image.data[0] = 210;
  image.data[1] = 206;
  image.data[2] = 226;
  return image;
}

function faceOnly(): Rgba {
  const image = blank(1200, 1600, WALL);
  fillRect(image, 450, 80, 300, 420, PERSON);
  return image;
}

describe("try-on photo checks", () => {
  it("rejects a face-only crop, a dark photo and a blurry photo, and accepts a full-body portrait", () => {
    const face = checkTryOnPhoto(faceOnly());
    assert.equal(face.ok, false);
    if (face.ok) return;
    assert.equal(face.fix, TRYON_FIX.feet);
    assert.equal(face.fix, "Step back so your feet are in frame.");

    const dark = checkTryOnPhoto(blank(1200, 1600, [8, 8, 10]));
    assert.equal(dark.ok, false);
    if (dark.ok) return;
    assert.equal(dark.fix, TRYON_FIX.dark);

    const blurry = gradient(1200, 1600);
    assert.ok(varianceOfLaplacian(blurry) < 8, "a smooth frame stays under the blur line");
    const blur = checkTryOnPhoto(blurry);
    assert.equal(blur.ok, false);
    if (blur.ok) return;
    assert.equal(blur.fix, TRYON_FIX.blur);

    const good = checkTryOnPhoto(fullBody());
    assert.equal(good.ok, true, good.ok ? "" : good.fix);
  });

  it("rejects landscape and a short long-edge before the other checks", () => {
    const wide = checkTryOnPhoto(blank(1600, 900, WALL));
    assert.equal(wide.ok, false);
    if (!wide.ok) assert.equal(wide.fix, TRYON_FIX.portrait);
    const small = checkTryOnPhoto(blank(800, 1100, WALL));
    assert.equal(small.ok, false);
    if (!small.ok) assert.equal(small.fix, TRYON_FIX.resolution);
  });

  it("uses a pose reader when one is registered, and ignores it when it is not", () => {
    const good = fullBody();
    assert.equal(checkTryOnPhoto(good).ok, true);
    setTryOnPoseReader(() => ({
      head: true,
      shoulders: true,
      hips: true,
      knees: false,
      ankles: false,
    }));
    try {
      const posed = checkTryOnPhoto(good);
      assert.equal(posed.ok, false);
      if (!posed.ok) assert.equal(posed.fix, TRYON_FIX.feet);
    } finally {
      setTryOnPoseReader(null);
    }
    assert.equal(checkTryOnPhoto(good).ok, true);
  });
});

describe("stored try-on photo", () => {
  it("is a 3:4 frame at long edge 1536, cropped to the person with a margin", () => {
    const source = fullBody();
    const box = personBox(source);
    assert.ok(box);
    const crop = expandBox(box, source.width, source.height, 0.05);
    assert.ok(crop.x > 0, "the far corner stays outside the person crop");
    assert.ok(crop.x <= box.x);
    assert.ok(crop.y <= box.y);
    assert.ok(crop.x + crop.w >= box.x + box.w);
    assert.ok(crop.y + crop.h >= box.y + box.h);
    const prepared = prepareTryOnPhoto(source);
    assert.equal(prepared.ok, true);
    if (!prepared.ok) return;
    assert.equal(prepared.width, STORE_WIDTH);
    assert.equal(prepared.height, STORE_HEIGHT);
    assert.equal(Math.max(prepared.width, prepared.height), STORE_LONG_EDGE);
    assert.ok(STORE_LONG_EDGE >= 1200);
    assert.equal(prepared.quality, STORE_QUALITY);
    assert.equal(prepared.quality, 0.9);
    const cx = Math.floor(prepared.width / 2);
    const cy = Math.floor(prepared.height / 2);
    const i = (cy * prepared.width + cx) * 4;
    assert.equal(prepared.data[i], PERSON[0]);
    assert.equal(prepared.data[i + 1], PERSON[1]);
    assert.equal(prepared.data[i + 2], PERSON[2]);
    let marker = 0;
    for (let p = 0; p < prepared.data.length; p += 4) {
      if (prepared.data[p] === 210 && prepared.data[p + 1] === 206 && prepared.data[p + 2] === 226) marker += 1;
    }
    assert.equal(marker, 0);
  });
});

describe("try-on request", () => {
  it("sends the person at 1024–1536 and each garment at 1024 from the cleanest source, one fetch per garment except shoes", async () => {
    const posts: { model: string; prompt: string; images: { url: string; type: string }[] }[] = [];
    const encoded: { text: string; mime: string; quality?: number; width: number; height: number }[] = [];
    const built = await buildTryOnRequest({
      person: { blob: new Blob(["person"]), width: 1152, height: 1536 },
      garments: [
        {
          name: "Stone trouser",
          category: "bottom",
          slot: "bottom",
          blob: new Blob(["bottom-cutout"]),
          source: "cutout",
          width: 720,
          height: 900,
        },
        {
          name: "Navy knit",
          category: "top",
          slot: "top",
          blob: new Blob(["top-render"]),
          source: "render",
          width: 800,
          height: 1000,
        },
        {
          name: "Brown loafer",
          category: "footwear",
          slot: "shoe",
          blob: new Blob(["shoe-cutout"]),
          source: "cutout",
          width: 640,
          height: 480,
        },
        {
          name: "Wool jacket",
          category: "outerwear",
          slot: "outer",
          blob: new Blob(["jacket-original"]),
          source: "original",
          width: 2000,
          height: 2500,
        },
      ],
      encode: async (blob, spec) => {
        encoded.push({ text: await blob.text(), ...spec });
        return `data:${spec.mime};base64,${spec.width}x${spec.height}:${await blob.text()}`;
      },
      personDataUrl: async (blob) => `data:image/jpeg;base64,kept:${await blob.text()}`,
    });
    assert.ok(Math.max(built.personWidth, built.personHeight) >= 1024);
    assert.ok(Math.max(built.personWidth, built.personHeight) <= 1536);
    assert.equal(built.refImage, "data:image/jpeg;base64,kept:person");
    assert.equal(encoded.some((row) => row.text === "person"), false);
    assert.deepEqual(built.garments.map((g) => g.slot), ["bottom", "top", "outer"]);
    assert.deepEqual(built.garments.map((g) => g.source), ["cutout", "render", "original"]);
    assert.deepEqual(encoded.map((row) => row.text), ["bottom-cutout", "top-render", "jacket-original"]);
    for (const row of encoded) {
      assert.equal(row.mime, "image/jpeg");
      assert.equal(row.quality, 0.92);
      assert.ok(Math.max(row.width, row.height) >= 1024);
    }
    for (const g of built.garments) assert.ok(g.longEdge >= 1024);

    const input = {
      refImage: built.refImage,
      garments: built.garments.map((g) => ({
        name: g.name,
        category: g.category,
        slot: g.slot,
        image: g.image,
      })),
    };
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      assert.equal(String(url), IMAGINE_EDIT_URL);
      const body = JSON.parse(String(init?.body)) as (typeof posts)[number];
      posts.push(body);
      return new Response(JSON.stringify({ data: [{ b64_json: "QQ==" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    let ran: { ok: boolean };
    try {
      ran = await runTryOnPasses(input, async (pass) => {
        const body = imagineEditBody(pass.prompt, pass.personImage, pass.garmentImage);
        const res = await fetch(IMAGINE_EDIT_URL, { method: "POST", body: JSON.stringify(body) });
        const json = (await res.json()) as { data: { b64_json: string }[] };
        return { ok: true as const, image: `data:image/png;base64,${json.data[0]!.b64_json}` };
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
    assert.equal(ran.ok, true);
    const sent = posts;
    const worn = input.garments.length;
    assert.equal(sent.length, worn);
    assert.equal(sent.length, 3);
    assert.equal(JSON.stringify(sent).includes("shoe-cutout"), false);
    assert.equal(JSON.stringify(sent).includes("Brown loafer"), false);
    assert.equal(sent[0]!.images[0]!.url, built.refImage);
    assert.equal(sent[1]!.images[0]!.url, "data:image/png;base64,QQ==");
    assert.equal(sent[2]!.images[0]!.url, "data:image/png;base64,QQ==");
    assert.deepEqual(
      sent.map((post) => post.images[1]!.url),
      built.garments.map((g) => g.image),
    );
    for (const post of sent) {
      assert.equal(post.model, IMAGINE_MODEL);
      assert.equal(post.images.length, 2);
      assert.doesNotMatch(post.prompt, FORBIDDEN);
      assert.match(post.prompt, /same face, hair, skin tone and body shape/);
    }
  });

  it("scales a short person up to 1024 and a long one down to 1536, once, as JPEG 0.92", async () => {
    assert.equal(personTargetEdge(1536), null);
    assert.equal(personTargetEdge(1200), null);
    assert.equal(personTargetEdge(900), 1024);
    assert.equal(personTargetEdge(4000), 1536);
    const specs: { quality?: number; mime: string; width: number; height: number }[] = [];
    const small = await buildTryOnRequest({
      person: { blob: new Blob(["small"]), width: 800, height: 1000 },
      garments: [],
      encode: async (_blob, spec) => {
        specs.push(spec);
        return "data:image/jpeg;base64,small";
      },
    });
    assert.equal(specs.length, 1);
    assert.equal(specs[0]!.mime, "image/jpeg");
    assert.equal(specs[0]!.quality, PERSON_JPEG_Q);
    assert.equal(Math.max(small.personWidth, small.personHeight), 1024);
    specs.length = 0;
    const big = await buildTryOnRequest({
      person: { blob: new Blob(["big"]), width: 2000, height: 3000 },
      garments: [],
      encode: async (_blob, spec) => {
        specs.push(spec);
        return "data:image/jpeg;base64,big";
      },
    });
    assert.equal(specs.length, 1);
    assert.equal(Math.max(big.personWidth, big.personHeight), 1536);
  });
});

describe("cleanest garment source", () => {
  it("prefers an approved render, then the cutout, then the original", async () => {
    assert.equal(
      cleanestTryOnSource({ coverChoice: "render", render: true, cutout: true, original: true }),
      "render",
    );
    assert.equal(
      cleanestTryOnSource({ coverChoice: "render", render: false, cutout: true, original: true }),
      "cutout",
    );
    assert.equal(
      cleanestTryOnSource({ coverChoice: "photo", render: true, cutout: true, original: true }),
      "cutout",
    );
    assert.equal(cleanestTryOnSource({ render: false, cutout: false, original: true }), "original");
    assert.equal(cleanestTryOnSource({ render: false, cutout: false, original: false }), null);

    const render = new Blob(["render-bytes"]);
    const cutout = new Blob(["cutout-bytes"]);
    const original = new Blob(["original-bytes"]);
    const loader = {
      getIdb: async (key: string) => {
        if (key.endsWith(":c")) return cutout;
        if (key.endsWith(":o")) return original;
        return null;
      },
      download: async () => null,
      signedFetch: async () => null,
    } as CoverLoader;
    const approved = await loadCleanestTryOnBlob(
      { id: "g1", coverChoice: "render" },
      loader,
      async (key) => (key === tryOnRenderKey("g1") ? render : null),
    );
    assert.equal(approved?.source, "render");
    assert.equal(await approved?.blob.text(), "render-bytes");
    const fell = await loadCleanestTryOnBlob(
      { id: "g1", coverChoice: "render" },
      loader,
      async () => null,
    );
    assert.equal(fell?.source, "cutout");
    const photo = await loadCleanestTryOnBlob(
      { id: "g1", coverChoice: "photo" },
      loader,
      async () => {
        throw new Error("render still is not used unless it was chosen");
      },
    );
    assert.equal(photo?.source, "cutout");
    const onlyOriginal = await loadCleanestTryOnBlob(
      { id: "g2" },
      {
        getIdb: async (key: string) => (key.endsWith(":o") ? original : null),
        download: async () => null,
        signedFetch: async () => null,
      } as CoverLoader,
      async () => null,
    );
    assert.equal(onlyOriginal?.source, "original");
    assert.equal(tryOnRenderKey("g1"), "idb:g1:r");
  });
});

describe("try-on prompt", () => {
  it("names the person without a fixed height, gender or beard, and reads a profile when one is present", () => {
    const plain = tryOnPassPrompt({ name: "Navy knit", slot: "top", first: true });
    assert.match(plain, /The person in image 1, same face, hair, skin tone and body shape/);
    assert.doesNotMatch(plain, FORBIDDEN);
    assert.doesNotMatch(plain, /\bheight\b/i);
    const withProfile = tryOnPassPrompt({
      name: "Navy knit",
      slot: "outer",
      first: false,
      profile: { height: "6 ft", build: "slim" },
      tuck: "Tuck THIS shirt.",
    });
    assert.match(withProfile, /Height 6 ft/);
    assert.match(withProfile, /Build slim/);
    assert.match(withProfile, /Tuck THIS shirt/);
    assert.doesNotMatch(withProfile, FORBIDDEN);
    assert.equal(readTryOnProfile({ garments: [], refPhoto: null, height: "6 ft" }), undefined);
    assert.deepEqual(readTryOnProfile({ profile: { height: "6 ft", build: "slim" } }), {
      height: "6 ft",
      build: "slim",
    });
    assert.deepEqual(readTryOnProfile({ height: "5 ft 4 in" }), { height: "5 ft 4 in" });
    const promptSrc = readFileSync(new URL("./prompt.ts", import.meta.url), "utf8");
    assert.doesNotMatch(promptSrc, FORBIDDEN);
    const ai = readFileSync(new URL("../ai.ts", import.meta.url), "utf8");
    const fn = ai.slice(ai.indexOf("export const onMePreview"), ai.indexOf("export function parseLookLine"));
    assert.doesNotMatch(fn, FORBIDDEN);
    const passes = planTryOnPasses({
      refImage: "person",
      garments: [
        { name: "loafer", category: "footwear", slot: "shoe", image: "shoe" },
        { name: "knit", category: "top", slot: "top", image: "top" },
        { name: "trouser", category: "bottom", slot: "bottom", image: "bottom" },
      ],
    });
    assert.deepEqual(passes.map((p) => p.slot), ["bottom", "top"]);
    assert.equal(passes.length, 2);
  });
});

describe("try-on guards", () => {
  it("keeps the legs and extra-garment checks and falls back when the face drifts", () => {
    const paper = new Uint8ClampedArray(48 * 12 * 4);
    for (let i = 0; i < paper.length; i += 4) {
      paper[i] = 244;
      paper[i + 1] = 239;
      paper[i + 2] = 230;
      paper[i + 3] = 255;
    }
    assert.equal(legsOnlyFromPixels(paper), true);
    const filled = new Uint8ClampedArray(paper);
    for (let i = 0; i < filled.length; i += 4) {
      filled[i] = 20;
      filled[i + 1] = 20;
      filled[i + 2] = 20;
    }
    assert.equal(legsOnlyFromPixels(filled), false);
    assert.equal(inventedWhiteFromPixels(filled), false);
    const face = new Uint8ClampedArray(32 * 4);
    const other = new Uint8ClampedArray(32 * 4);
    for (let i = 0; i < face.length; i += 4) {
      face[i] = 40;
      face[i + 1] = 30;
      face[i + 2] = 24;
      other[i] = 250;
      other[i + 1] = 250;
      other[i + 2] = 250;
    }
    assert.equal(histogramsDrift(face, face), false);
    assert.equal(histogramsDrift(face, other), true);
    assert.equal(tryOnGuardFailure({ legs: true, extras: false, face: false }), "On you cropped to the legs — keeping the kit.");
    assert.match(tryOnGuardFailure({ legs: false, extras: true, face: false }) ?? "", /keeping the kit/);
    assert.equal(tryOnGuardFailure({ legs: false, extras: false, face: true }), "On you changed the face — keeping the kit.");
    assert.equal(tryOnGuardFailure({ legs: false, extras: false, face: false }), null);
    const onMe = readFileSync(new URL("../../components/closet/on-me.tsx", import.meta.url), "utf8");
    const dress = onMe.slice(onMe.indexOf("export async function dressLook"), onMe.indexOf("export async function isLegsOnlyBody"));
    assert.match(dress, /isLegsOnlyBody\(ran\.image\)/);
    assert.match(dress, /inventedExtras\(ran\.image, worn\)/);
    assert.match(dress, /faceDrifted\(/);
    assert.match(dress, /tryOnGuardFailure/);
    const sheet = readFileSync(new URL("../../components/shell/top-bar.tsx", import.meta.url), "utf8");
    assert.ok(sheet.indexOf("acceptTryOnFile") < sheet.indexOf("putImage(REF_KEY"));
    assert.match(sheet, /setRefPhoto\(REF_KEY, backup\)/);
  });
});

function threeGarments(encode: (blob: Blob, spec: { width: number; height: number; mime: string; quality?: number }) => Promise<string>) {
  return buildTryOnRequest({
    person: { blob: new Blob(["person"]), width: 1152, height: 1536 },
    garments: [
      { name: "Trouser", category: "bottom", slot: "bottom", blob: new Blob(["b"]), source: "cutout", width: 1024, height: 1024 },
      { name: "Knit", category: "top", slot: "top", blob: new Blob(["t"]), source: "cutout", width: 1024, height: 1024 },
      { name: "Loafer", category: "footwear", slot: "shoe", blob: new Blob(["s"]), source: "cutout", width: 1024, height: 1024 },
      { name: "Jacket", category: "outerwear", slot: "outer", blob: new Blob(["j"]), source: "original", width: 1024, height: 1024 },
    ],
    encode,
    personDataUrl: async () => "data:image/jpeg;base64,person",
  });
}

describe("one paid pass per garment", () => {
  it("calls the edit once per garment, skips a failed pass's successor, and stops when aborted", async () => {
    const built = await threeGarments(async (_blob, spec) => `data:${spec.mime};base64,${spec.width}`);
    assert.equal(built.garments.length, 3);
    for (const g of built.garments) {
      const prompt = "The person in image 1.";
      assert.ok(passBodyBytes(built.refImage, g.image, prompt) < PASS_BODY_MAX_BYTES);
      assert.ok(g.longEdge >= 1024);
    }
    const input = {
      refImage: built.refImage,
      garments: built.garments.map((g) => ({ name: g.name, category: g.category, slot: g.slot, image: g.image })),
    };
    let calls = 0;
    const look = await runTryOnPasses(input, async () => {
      calls += 1;
      return { ok: true, image: `data:image/jpeg;base64,${calls}` };
    });
    assert.equal(look.ok, true);
    if (look.ok) assert.equal(look.calls, 3);
    assert.equal(calls, 3);
    calls = 0;
    const again = await runTryOnPasses(input, async () => {
      calls += 1;
      return { ok: true, image: `data:image/jpeg;base64,r${calls}` };
    });
    assert.equal(again.ok, true);
    if (again.ok) assert.equal(again.calls, 3);
    calls = 0;
    const failed = await runTryOnPasses(input, async () => {
      calls += 1;
      if (calls === 2) return { ok: false, error: "pass failed" };
      return { ok: true, image: `data:image/jpeg;base64,f${calls}` };
    });
    assert.equal(calls, 2);
    assert.equal(failed.ok, false);
    if (!failed.ok) {
      assert.equal(failed.partial?.done, 1);
      assert.equal(failed.calls, 2);
    }
    calls = 0;
    const ctrl = new AbortController();
    const stopped = await runTryOnPasses(
      input,
      async () => {
        calls += 1;
        ctrl.abort();
        return { ok: true, image: "data:image/jpeg;base64,a" };
      },
      { signal: ctrl.signal },
    );
    assert.equal(calls, 1);
    assert.equal(stopped.ok, false);
    if (!stopped.ok) assert.equal(stopped.aborted, true);
    calls = 0;
    const resumed = await runTryOnPasses(
      input,
      async () => {
        calls += 1;
        return { ok: true, image: "data:image/jpeg;base64,rest" };
      },
      { skip: 1, startImage: "data:image/jpeg;base64,kept" },
    );
    assert.equal(calls, 2);
    assert.equal(resumed.ok, true);
  });

  it("shrinks a garment that would push one pass over 3.8 MB, and a 1024 JPEG fixture stays under it", async () => {
    assert.equal(smallerEdge(1024), 921);
    assert.equal(smallerEdge(768), 768);
    const huge = await buildTryOnRequest({
      person: { blob: new Blob(["p"]), width: 1024, height: 1536 },
      personDataUrl: async () => "P".repeat(2_000_000),
      garments: [
        {
          name: "Knit",
          category: "top",
          slot: "top",
          blob: new Blob(["g"]),
          source: "cutout",
          width: 1024,
          height: 1024,
        },
      ],
      encode: async (_blob, spec) => "G".repeat(spec.width * 2200),
    });
    const garment = huge.garments[0]!;
    assert.ok(garment.longEdge < 1024);
    assert.ok(garment.longEdge >= 768);
    const prompt = "The person in image 1, same face, hair, skin tone and body shape.";
    assert.ok(passBodyBytes(huge.refImage, garment.image, prompt) <= PASS_BODY_MAX_BYTES);
    const fitted = await threeGarments(async (_blob, spec) => `data:image/jpeg;base64,${spec.width}x${spec.quality}`);
    let total = fitted.refImage.length;
    for (const g of fitted.garments) {
      total += g.image.length;
      assert.ok(passBodyBytes(fitted.refImage, g.image, prompt) < PASS_BODY_MAX_BYTES);
    }
    assert.ok(total < PASS_BODY_MAX_BYTES);
  });

  it("charges onMePass once per call and does not retry", () => {
    const ai = readFileSync(new URL("../ai.ts", import.meta.url), "utf8");
    const fn = ai.slice(ai.indexOf("export const onMePass"), ai.indexOf("export function parseLookLine"));
    assert.equal(fn.match(/callerGate\(/g)?.length, 1);
    assert.equal(fn.match(/xaiFetch\(/g)?.length, 1);
    assert.equal(fn.includes("onMeRetryMs"), false);
    assert.equal(fn.includes("422"), false);
    assert.match(fn, /callerGate\(context, "onMePass"\)/);
    assert.match(fn, /ONME_TIMEOUT_MS/);
    const gateAt = fn.indexOf("callerGate(");
    const fetchAt = fn.indexOf("xaiFetch(");
    assert.ok(gateAt > 0 && gateAt < fetchAt);
  });
});
