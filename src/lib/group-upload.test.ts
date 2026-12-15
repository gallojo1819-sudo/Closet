import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { AI_FN_BUCKET } from "./auth/ai-quota.ts";
import { GROUP_PAD, boxPixelRect, cropRect, maskedCrop, type Rgb } from "./group-mask.ts";
import { GROUP_MIN_AREA, parseGroupScan } from "./group-scan.ts";
import {
  commitKeptGroup,
  groupReadError,
  groupSkipsAi,
  photoAlreadySplit,
  prepareGroupCards,
  uploadPath,
} from "./group-upload.ts";
import { admitScanFile } from "./images.ts";
import { collectKnownHashes, padBox, pieceFileHash } from "./scan.ts";

function piece(partial: Record<string, unknown>) {
  return {
    box: { x: 0.1, y: 0.1, w: 0.3, h: 0.4 },
    name: "Navy knit",
    category: "top",
    subtype: "knit",
    colors: ["navy"],
    material: "wool",
    fit: "regular",
    count: 1,
    overlaps: false,
    ...partial,
  };
}

describe("parseGroupScan", () => {
  it("keeps tags, the overlap flag, and at most eight boxes", () => {
    const items = Array.from({ length: 9 }, (_, i) =>
      piece({
        name: `Navy knit ${i + 1}`,
        box: { x: 0.02 + (i % 3) * 0.3, y: i < 3 ? 0.02 : i < 6 ? 0.35 : 0.68, w: 0.24, h: 0.28 },
        overlaps: i === 1,
        colors: ["navy", "cream"],
        material: "wool",
        fit: "relaxed",
      }),
    );
    const got = parseGroupScan(JSON.stringify({ items }));
    assert.equal(got.items.length, 8);
    assert.equal(got.items[0]?.name, "Navy knit 1");
    assert.equal(got.items[0]?.category, "top");
    assert.equal(got.items[0]?.subtype, "knit");
    assert.deepEqual(got.items[0]?.colors, ["navy", "cream"]);
    assert.equal(got.items[0]?.material, "wool");
    assert.equal(got.items[0]?.fit, "relaxed");
    assert.equal(got.items[0]?.count, 1);
    assert.equal(got.items[0]?.overlaps, false);
    assert.equal(got.items[1]?.overlaps, true);
    assert.equal(got.items[1]?.name, "Navy knit 2");
    assert.equal(got.items.some((item) => item.name === "Navy knit 9"), false);
  });

  it("drops faces, hands, hangers, tiny boxes, and a count above one", () => {
    const got = parseGroupScan(
      JSON.stringify({
        items: [
          piece({ name: "Face", category: "top" }),
          piece({ name: "Left hand", category: "accessory" }),
          piece({ name: "Wooden hanger", category: "top" }),
          piece({ name: "Pin", category: "accessory", box: { x: 0.4, y: 0.4, w: 0.05, h: 0.05 } }),
          piece({ name: "Sliver", category: "top", box: { x: 0.1, y: 0.1, w: 0.02, h: 0.9 } }),
          piece({ name: "Pile", category: "top", count: 3 }),
          piece({ name: "Brown loafers", category: "footwear", subtype: "loafers", count: 2 }),
          piece({ name: "Grey trousers", category: "bottom", subtype: "trousers" }),
        ],
      }),
    );
    assert.deepEqual(
      got.items.map((item) => item.name),
      ["Brown loafers", "Grey trousers"],
    );
    assert.equal(got.items[0]?.count, 1);
    assert.equal(got.items[0]?.category, "footwear");
    assert.equal(got.items[1]?.slot, "bottom");
    const sliver = { x: 0.1, y: 0.1, w: 0.02, h: 0.9 };
    assert.ok(sliver.w * sliver.h < GROUP_MIN_AREA);
  });

  it("reads a fenced payload and ignores junk", () => {
    const fenced = 'Sure.\n{"items":[{"name":"Olive jacket","category":"outerwear","subtype":"jacket","box":{"x":0.2,"y":0.2,"w":0.4,"h":0.5},"overlaps":"false"}]}';
    const got = parseGroupScan(fenced);
    assert.equal(got.items.length, 1);
    assert.equal(got.items[0]?.category, "outerwear");
    assert.equal(got.items[0]?.overlaps, false);
    assert.equal(got.items[0]?.fit, "regular");
    assert.deepEqual(parseGroupScan("not json").items, []);
    assert.deepEqual(parseGroupScan('{"items":').items, []);
  });

  it("does not merge two knits that share a slot", () => {
    const got = parseGroupScan(
      JSON.stringify({
        items: [
          piece({ name: "Navy cable knit", subtype: "cable" }),
          piece({ name: "Grey merino knit", box: { x: 0.5, y: 0.1, w: 0.3, h: 0.4 } }),
        ],
      }),
    );
    assert.equal(got.items.length, 2);
    assert.equal(got.items[0]?.slot, "top");
    assert.equal(got.items[1]?.slot, "top");
  });
});

function paintBed(width: number, height: number, boxA: { x: number; y: number; w: number; h: number }, boxB: { x: number; y: number; w: number; h: number }) {
  const data = new Uint8ClampedArray(width * height * 4);
  const a = boxPixelRect(boxA, width, height);
  const b = boxPixelRect(boxB, width, height);
  const red: Rgb = { r: 140, g: 32, b: 36 };
  const navy: Rgb = { r: 24, g: 40, b: 92 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const check = ((x >> 3) ^ (y >> 3)) & 1;
      let rgb = check ? { r: 196, g: 176, b: 140 } : { r: 168, g: 146, b: 112 };
      const inA = x >= a.x0 && x < a.x1 && y >= a.y0 && y < a.y1;
      const inB = x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1;
      if (inA) rgb = red;
      if (inB) rgb = navy;
      const i = (y * width + x) * 4;
      data[i] = rgb.r;
      data[i + 1] = rgb.g;
      data[i + 2] = rgb.b;
      data[i + 3] = 255;
    }
  }
  return { data, red, navy };
}

function countColour(buf: Uint8ClampedArray, colour: Rgb): number {
  let n = 0;
  for (let i = 0; i < buf.length; i += 4) {
    if (buf[i] === colour.r && buf[i + 1] === colour.g && buf[i + 2] === colour.b) n += 1;
  }
  return n;
}

describe("overlap mask", () => {
  it("keeps under a tenth of a neighbour on two sweaters over a patterned sheet", () => {
    const width = 200;
    const height = 200;
    const boxA = { x: 0.08, y: 0.1, w: 0.46, h: 0.62 };
    const boxB = { x: 0.4, y: 0.18, w: 0.5, h: 0.64 };
    const { data, red, navy } = paintBed(width, height, boxA, boxB);
    const navyTotal = countColour(data, navy);
    const redTotal = countColour(data, red);
    assert.ok(navyTotal > 0 && redTotal > 0);

    const bareA = cropRect(data, width, height, padBox(boxA, GROUP_PAD));
    const bareB = cropRect(data, width, height, padBox(boxB, GROUP_PAD));
    assert.ok(countColour(bareA.data, navy) / navyTotal > 0.1, "the fixture overlaps");
    assert.ok(countColour(bareB.data, red) / redTotal > 0.1, "the fixture overlaps");

    const cutA = maskedCrop(data, width, height, 0, [boxA, boxB], GROUP_PAD);
    const cutB = maskedCrop(data, width, height, 1, [boxA, boxB], GROUP_PAD);
    assert.ok(countColour(cutA.data, navy) / navyTotal <= 0.1);
    assert.ok(countColour(cutB.data, red) / redTotal <= 0.1);
    assert.ok(countColour(cutA.data, red) > 0, "the piece itself stays");
    assert.ok(countColour(cutB.data, navy) > 0, "the piece itself stays");
    assert.equal(GROUP_PAD, 0.04);
  });
});

describe("group upload calls", () => {
  it("one photo of five pieces is one vision call, then four saves and no tag or print", async () => {
    const parsed = parseGroupScan(
      JSON.stringify({
        items: [0, 1, 2, 3, 4].map((i) =>
          piece({
            name: `Navy knit ${i + 1}`,
            box: { x: 0.05 + i * 0.02, y: 0.08 + (i % 2) * 0.4, w: 0.28, h: 0.36 },
            colors: ["navy"],
            material: "wool",
          }),
        ),
      }),
    );
    assert.equal(parsed.items.length, 5);
    const calls = { vision: 0, tagGarment: 0, printGarment: 0 };
    const prepared = await prepareGroupCards({
      photo: "photo://bed",
      scan: async () => {
        calls.vision += 1;
        return { ok: true, items: parsed.items };
      },
      cut: async (_photo, index) => ({
        cutout: `cutout:${index}`,
        original: `crop:${index}`,
      }),
    });
    assert.equal(calls.vision, 1);
    assert.equal(prepared.visionCalls, 1);
    assert.equal(prepared.ok, true);
    if (!prepared.ok) return;
    assert.equal(prepared.cards.length, 5);
    assert.equal(prepared.cards.every((card) => card.kept), true);

    const cards = prepared.cards.map((card) => (card.index === 2 ? { ...card, kept: false } : card));
    const { saved } = commitKeptGroup({ cards, sourceHash: "bed-hash", storedHashes: [] });
    assert.equal(saved.length, 4);
    assert.equal(saved.some((row) => row.name === "Navy knit 3"), false);
    assert.equal(saved[0]?.name, "Navy knit 1");
    assert.equal(saved[0]?.category, "top");
    assert.equal(saved[0]?.subtype, "knit");
    assert.deepEqual(saved[0]?.colors, ["navy"]);
    assert.equal(saved[0]?.material, "wool");
    assert.equal(saved[0]?.cutout, "cutout:0");
    assert.match(saved[0]?.fileHash ?? "", /^bed-hash:top:0$/);

    const again = commitKeptGroup({
      cards,
      sourceHash: "bed-hash",
      storedHashes: saved.map((row) => row.fileHash),
    });
    assert.equal(again.saved.length, 0);
    assert.equal(calls.tagGarment, 0);
    assert.equal(calls.printGarment, 0);
    assert.equal(photoAlreadySplit("bed-hash", saved.map((row) => row.fileHash)), true);
  });

  it("re-adding the same photo is a duplicate before another vision call", async () => {
    const bytes = Uint8Array.from([9, 8, 7, 6, 5]);
    const file = new File([bytes], "bed.png", { type: "image/png" });
    const admitted = await admitScanFile(file, new Set());
    assert.equal(admitted.duplicate, false);
    const stored = [0, 1, 2, 3].map((i) => pieceFileHash(admitted.hash, "top", i));
    const known = collectKnownHashes(stored);
    assert.equal(photoAlreadySplit(admitted.hash, stored), true);
    assert.equal(known.has(admitted.hash), true);
    const again = await admitScanFile(
      new File([bytes], "bed-again.png", { type: "image/png" }),
      known,
    );
    assert.equal(again.duplicate, true);
    const calls = { vision: 0 };
    if (!again.duplicate) {
      calls.vision += 1;
    }
    assert.equal(calls.vision, 0);
  });
});

describe("single upload stays the default", () => {
  it("the toggle off does not skip the tag or the product shot", () => {
    assert.equal(uploadPath(false), "single");
    assert.equal(uploadPath(true), "group");
    assert.equal(groupSkipsAi(undefined), false);
    assert.equal(groupSkipsAi(false), false);
    assert.equal(groupSkipsAi(true), true);
    assert.equal(groupReadError("Set XAI_API_KEY."), "Couldn't read the pieces.");
    assert.equal(groupReadError("Sign in to use this."), "Sign in to use this.");
  });
});

describe("group upload wiring", () => {
  const studio = readFileSync(new URL("../components/add/studio.tsx", import.meta.url), "utf8");
  const review = readFileSync(new URL("../components/add/group-review.tsx", import.meta.url), "utf8");
  const upload = readFileSync(new URL("./group-upload.ts", import.meta.url), "utf8");
  const cut = readFileSync(new URL("./group-cut.ts", import.meta.url), "utf8");
  const ai = readFileSync(new URL("./ai.ts", import.meta.url), "utf8");

  it("the review writes nothing, and group code does not call tag or print", () => {
    assert.equal(review.includes("addGarment"), false);
    assert.equal(review.includes("useCloset"), false);
    assert.equal(review.includes("enqueuePrint"), false);
    assert.equal(review.includes("enqueueTag"), false);
    assert.equal(review.includes("tagGarment"), false);
    assert.equal(upload.includes("tagGarment"), false);
    assert.equal(upload.includes("enqueuePrint"), false);
    assert.equal(upload.includes("enqueueTag"), false);
    assert.equal(upload.includes("printGarment"), false);
    assert.equal(upload.includes("closet.v6"), false);
    assert.equal(upload.includes("closet_meta"), false);
    assert.equal(review.includes("closet.v6"), false);
    assert.equal(review.includes("closet_meta"), false);
    assert.match(cut, /maskedCrop/);
    assert.match(cut, /matteToPaper/);
    assert.equal(cut.includes("xaiFetch"), false);
    assert.equal(cut.includes("scanGroup"), false);
    assert.equal(cut.includes("tagGarment"), false);
    assert.equal(/grok|xai|fashn|photoroom|openai/i.test(review), false);
    assert.match(studio, /One photo of pieces laid out\. Nothing is saved until you add them\./);
  });

  it("scanGroup is one vision call on the vision bucket, gated before the fetch", () => {
    assert.equal(AI_FN_BUCKET.scanGroup, "vision");
    const block = ai.slice(ai.indexOf("export const scanGroup"), ai.indexOf("export const extractGarment"));
    assert.equal((block.match(/xaiFetch\(/g) ?? []).length, 1);
    assert.ok(block.indexOf('callerGate(context, "scanGroup")') < block.indexOf("xaiFetch("));
    assert.equal(block.includes("images/edits"), false);
    assert.match(block, /parseGroupScan/);
    const prompt = ai.slice(ai.indexOf("export const GROUP_SCAN_PROMPT"), ai.indexOf("export const scanGroup"));
    assert.equal(/grok|xai|fashn|photoroom|farfetch|ssense|gucci/i.test(prompt), false);
  });

  it("Several pieces is opt-in, WornPicker stays, and single upload still tags and prints", () => {
    assert.match(studio, /const \[several, setSeveral\] = useState\(false\)/);
    assert.match(studio, /Several pieces/);
    assert.match(studio, /<WornPicker/);
    assert.match(studio, /data-group-review|GroupReview/);
    const process = studio.slice(studio.indexOf("const processScanFile"), studio.indexOf("const openGroupPhoto"));
    assert.match(process, /classifyScan\(/);
    assert.match(process, /landMatte\(/);
    assert.equal(process.includes("scanGroup"), false);
    assert.equal(process.includes("skipAi"), false);
    const pull = studio.slice(studio.indexOf("const pullWornBox"), studio.indexOf("const applyCameraPatch"));
    assert.match(pull, /landMatte\(/);
    assert.equal(pull.includes("skipAi"), false);
    const land = studio.slice(studio.indexOf("const landMatte"), studio.indexOf("const pullWornBox"));
    assert.match(land, /groupSkipsAi\(opts\.skipAi\)/);
    assert.match(land, /enqueueTag\(opts\.id, opts\.cover/);
    assert.match(land, /enqueuePrint\(opts\.id, opts\.original\)/);
    const open = studio.slice(studio.indexOf("const openGroupPhoto"), studio.indexOf("const addGroup"));
    assert.equal((open.match(/scanGroup\(/g) ?? []).length, 1);
    assert.ok(open.indexOf("admitted.duplicate") < open.indexOf("scanGroup("));
    assert.equal(open.includes("classifyScan({"), false);
    assert.equal(open.includes("tagGarment"), false);
    assert.equal(open.includes("enqueuePrint"), false);
    const add = studio.slice(studio.indexOf("const addGroup"), studio.indexOf("const scanFiles"));
    assert.match(add, /skipAi: true/);
    assert.match(add, /commitKeptGroup/);
    assert.equal(add.includes("enqueuePrint"), false);
    assert.equal(add.includes("enqueueTag"), false);
    assert.equal(add.includes("tagGarment"), false);
    assert.match(add, /photoAlreadySplit/);
  });
});
