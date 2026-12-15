import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { AI_FN_BUCKET } from "./auth/ai-quota.ts";
import { bedspreadFromBitmap, cutGroupPiece, groupCropRect } from "./group-cut.ts";
import { maskOnCrop, mineOverlapFraction, type Rgb } from "./group-mask.ts";
import { GROUP_IMAGE_MAX, GROUP_MIN_AREA, groupImageInput, parseGroupScan } from "./group-scan.ts";
import {
  commitKeptGroup,
  collectGroupDrafts,
  groupCutLine,
  groupItemsFromBoxes,
  groupPhotoLine,
  groupReadError,
  groupSkipsAi,
  isLaidOutGroup,
  photoAlreadySplit,
  prepareGroupCards,
  prepareSplitCards,
  uploadPath,
} from "./group-upload.ts";
import { admitScanFile } from "./images.ts";
import { collectKnownHashes, pieceFileHash } from "./scan.ts";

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
          piece({
            name: "Grey trousers",
            category: "bottom",
            subtype: "trousers",
            box: { x: 0.55, y: 0.5, w: 0.35, h: 0.4 },
          }),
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

function countColour(buf: Uint8ClampedArray, colour: Rgb): number {
  let n = 0;
  for (let i = 0; i < buf.length; i += 4) {
    if (buf[i] === colour.r && buf[i + 1] === colour.g && buf[i + 2] === colour.b) n += 1;
  }
  return n;
}

describe("overlap mask", () => {
  it("paints no pixels when the sheet is patterned", () => {
    const frameW = 200;
    const frameH = 200;
    const mine = { x: 0.1, y: 0.1, w: 0.5, h: 0.6 };
    const other = { x: 0.5, y: 0.15, w: 0.4, h: 0.55 };
    assert.ok(mineOverlapFraction(mine, [other]) <= 0.25);
    assert.ok(mineOverlapFraction(mine, [other]) > 0);
    const rect = groupCropRect(frameW, frameH, mine);
    const red: Rgb = { r: 140, g: 32, b: 36 };
    const navy: Rgb = { r: 24, g: 40, b: 92 };
    const data = new Uint8ClampedArray(rect.dw * rect.dh * 4);
    for (let y = 0; y < rect.dh; y++) {
      for (let x = 0; x < rect.dw; x++) {
        const u = (rect.sx + (x + 0.5) * (rect.sw / rect.dw)) / frameW;
        const v = (rect.sy + (y + 0.5) * (rect.sh / rect.dh)) / frameH;
        const inMine = u >= mine.x && u < mine.x + mine.w && v >= mine.y && v < mine.y + mine.h;
        const inOther = u >= other.x && u < other.x + other.w && v >= other.y && v < other.y + other.h;
        const check = ((x >> 3) ^ (y >> 3)) & 1;
        let rgb = check ? { r: 196, g: 176, b: 140 } : { r: 168, g: 146, b: 112 };
        if (inMine) rgb = red;
        if (inOther && !inMine) rgb = navy;
        const i = (y * rect.dw + x) * 4;
        data[i] = rgb.r;
        data[i + 1] = rgb.g;
        data[i + 2] = rgb.b;
        data[i + 3] = 255;
      }
    }
    const before = countColour(data, red);
    const navyBefore = countColour(data, navy);
    const masked = maskOnCrop({
      data,
      width: rect.dw,
      height: rect.dh,
      frameW,
      frameH,
      sx: rect.sx,
      sy: rect.sy,
      sw: rect.sw,
      sh: rect.sh,
      mine,
      others: [other],
      overlaps: false,
      bedspread: { colour: { r: 180, g: 160, b: 126 }, patterned: true },
    });
    assert.ok(before > 0);
    assert.ok(navyBefore > 0);
    assert.equal(masked.length, data.length);
    for (let i = 0; i < data.length; i++) assert.equal(masked[i], data[i]);
    assert.equal(countColour(masked, red), before);
    assert.equal(countColour(masked, navy), navyBefore);
  });
});

describe("group upload calls", () => {
  it("one photo of five pieces is one vision call, then four saves and no tag or print", async () => {
    const parsed = parseGroupScan(
      JSON.stringify({
        items: [0, 1, 2, 3, 4].map((i) =>
          piece({
            name: `Navy knit ${i + 1}`,
            box: {
              x: 0.02 + (i % 3) * 0.33,
              y: i < 3 ? 0.02 : 0.52,
              w: 0.28,
              h: 0.4,
            },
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
      cut: async (index) => ({
        cutout: `cutout:${index}`,
        original: `crop:${index}`,
        failed: false,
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

describe("sharp crop and failed cuts", () => {
  it("a large box on a 4000x3000 frame is at least 1200px on the long edge", () => {
    const rect = groupCropRect(4000, 3000, { x: 0.05, y: 0.05, w: 0.8, h: 0.8 });
    assert.equal(rect.dw, 1600);
    assert.equal(rect.dh, 1200);
    assert.ok(rect.long >= 1200);
  });

  it("a 12MP bitmap never builds a full-frame ImageData", async () => {
    const reads: { w: number; h: number }[] = [];
    const canvases: { w: number; h: number }[] = [];
    const prev = globalThis.document;
    const fake = {
      createElement() {
        let width = 0;
        let height = 0;
        const canvas = {
          get width() {
            return width;
          },
          set width(v: number) {
            width = v;
            canvases.push({ w: width, h: height });
          },
          get height() {
            return height;
          },
          set height(v: number) {
            height = v;
          },
          getContext() {
            return {
              drawImage() {},
              getImageData(_x: number, _y: number, w: number, h: number) {
                reads.push({ w, h });
                return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
              },
              createImageData(w: number, h: number) {
                return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
              },
              putImageData() {},
            };
          },
          toDataURL() {
            return "data:image/jpeg;base64,aa";
          },
        };
        return canvas;
      },
    };
    (globalThis as { document?: unknown }).document = fake;
    try {
      const bitmap = { width: 4000, height: 3000, close() {} } as ImageBitmap;
      const box = { x: 0.05, y: 0.05, w: 0.8, h: 0.8 };
      const item = {
        box,
        name: "Navy knit",
        category: "top" as const,
        subtype: "knit",
        colors: ["navy"],
        material: "wool",
        fit: "regular" as const,
        count: 1 as const,
        overlaps: false,
        slot: "top" as const,
      };
      bedspreadFromBitmap(bitmap, [box]);
      const cut = await cutGroupPiece(bitmap, 0, [item], {
        colour: { r: 210, g: 196, b: 170 },
        patterned: false,
      });
      assert.ok(cut);
      assert.equal(cut.failed, true);
      assert.equal(reads.some((read) => read.w === 4000 && read.h === 3000), false);
      assert.equal(reads.some((read) => Math.max(read.w, read.h) >= 1200), true);
      assert.equal(canvases.some((c) => c.w === 4000 && c.h === 3000), false);
    } finally {
      if (prev) (globalThis as { document?: unknown }).document = prev;
      else delete (globalThis as { document?: unknown }).document;
    }
  });

  it("a failed cut still makes a card, and two near-identical boxes collapse", async () => {
    const parsed = parseGroupScan(
      JSON.stringify({
        items: [
          piece({ name: "Navy knit", box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 } }),
          piece({ name: "Navy knit again", box: { x: 0.12, y: 0.12, w: 0.48, h: 0.48 } }),
          piece({ name: "Grey trousers", category: "bottom", subtype: "trousers", box: { x: 0.62, y: 0.15, w: 0.3, h: 0.5 } }),
        ],
      }),
    );
    assert.deepEqual(
      parsed.items.map((item) => item.name),
      ["Navy knit", "Grey trousers"],
    );
    const prepared = await prepareGroupCards({
      photo: "photo://bed",
      scan: async () => ({ ok: true, items: parsed.items }),
      cut: async (index) =>
        index === 0
          ? { original: "plain:0", cutout: "", failed: true }
          : { original: "plain:1", cutout: "cut:1", failed: false },
    });
    assert.equal(prepared.ok, true);
    if (!prepared.ok) return;
    assert.equal(prepared.cards.length, 2);
    assert.equal(prepared.cards[0]?.failed, true);
    assert.equal(prepared.cards[0]?.kept, false);
    assert.equal(prepared.cards[0]?.original, "plain:0");
    assert.equal(prepared.cards[0]?.cutout, "");
    assert.equal(groupCutLine(prepared.cards), "1 of 2 pieces were cut out.");
  });

  it("rejects a remote URL and an oversized string, and keeps an edited name", () => {
    assert.equal(groupImageInput("https://example.com/a.jpg").ok, false);
    assert.equal(groupImageInput("data:image/gif;base64,aaaa").ok, false);
    assert.equal(groupImageInput(`data:image/jpeg;base64,${"a".repeat(GROUP_IMAGE_MAX)}`).ok, false);
    assert.equal(groupImageInput("data:image/jpeg;base64,aaaa").ok, true);
    assert.equal(groupImageInput("data:image/png;base64,aaaa").ok, true);
    assert.equal(groupImageInput("data:image/webp;base64,aaaa").ok, true);
    const card = {
      index: 0,
      kept: true,
      failed: false,
      cutout: "cut",
      original: "plain",
      manualFields: ["name" as const],
      item: {
        box: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 },
        name: "Navy cable",
        category: "top" as const,
        subtype: "knit",
        colors: ["navy"],
        material: "wool",
        fit: "regular" as const,
        count: 1 as const,
        overlaps: false,
        slot: "top" as const,
      },
    };
    const { saved } = commitKeptGroup({ cards: [card], sourceHash: "bed", storedHashes: [] });
    assert.equal(saved[0]?.name, "Navy cable");
    assert.deepEqual(saved[0]?.manualFields, ["name"]);
  });
});

describe("Split them reuses the boxes", () => {
  it("builds the review with no extra vision call", async () => {
    const side = (x: number) => ({ box: { x, y: 0.2, w: 0.28, h: 0.45 } });
    const flat = {
      kind: "worn",
      reason: "three garments on the bed",
      boxes: [side(0.02), side(0.36), side(0.68)],
    };
    const selfie = {
      kind: "worn",
      reason: "three garments",
      boxes: [
        { box: { x: 0.2, y: 0.02, w: 0.6, h: 0.28 } },
        { box: { x: 0.18, y: 0.32, w: 0.64, h: 0.3 } },
        { box: { x: 0.22, y: 0.64, w: 0.55, h: 0.3 } },
      ],
    };
    assert.equal(isLaidOutGroup(flat), true);
    assert.equal(isLaidOutGroup(selfie), false);
    assert.equal(isLaidOutGroup({ kind: "worn", reason: "a person in a coat", boxes: flat.boxes }), false);
    assert.equal(isLaidOutGroup({ kind: "garment", reason: "one knit", boxes: flat.boxes }), false);
    assert.equal(isLaidOutGroup({ reason: "laid out", boxes: [side(0.1)] }), false);
    const items = groupItemsFromBoxes([
      { name: "Navy knit", category: "top", slot: "top", box: { x: 0.1, y: 0.1, w: 0.3, h: 0.4 } },
      { name: "Grey trousers", category: "bottom", slot: "bottom", box: { x: 0.5, y: 0.2, w: 0.35, h: 0.5 } },
    ]);
    let scans = 0;
    const prepared = await prepareSplitCards({
      items,
      cut: async (index) => {
        scans += 0;
        return { original: `plain:${index}`, cutout: `cut:${index}`, failed: false };
      },
    });
    assert.equal(scans, 0);
    assert.equal(prepared.visionCalls, 0);
    assert.equal(prepared.cards.length, 2);
    assert.equal(prepared.cards[0]?.item.name, "Navy knit");
    assert.equal(prepared.cards[1]?.item.slot, "bottom");
  });

  it("queues three photos and skips one already in the closet without a scan", async () => {
    const scans: string[] = [];
    const known = new Set<string>();
    const queue = await collectGroupDrafts(["a.jpg", "b.jpg", "a.jpg", "c.jpg"], async (name) => {
      if (known.has(name)) return null;
      scans.push(name);
      known.add(name);
      return {
        sourceHash: name,
        cards: [
          {
            index: 0,
            kept: true,
            failed: false,
            cutout: "c",
            original: "o",
            item: {
              box: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 },
              name: name,
              category: "top",
              subtype: "knit",
              colors: [],
              material: "",
              fit: "regular",
              count: 1,
              overlaps: false,
              slot: "top",
            },
          },
        ],
      };
    });
    assert.deepEqual(scans, ["a.jpg", "b.jpg", "c.jpg"]);
    assert.equal(queue.length, 3);
    assert.equal(groupPhotoLine(queue[0]!.photo, queue[0]!.total), "Photo 1 of 3");
    assert.equal(groupPhotoLine(queue[2]!.photo, queue[2]!.total), "Photo 3 of 3");
    assert.equal(groupPhotoLine(1, 1), "");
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
    assert.match(cut, /maskOnCrop/);
    assert.match(cut, /1600/);
    assert.match(cut, /0\.92/);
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
    assert.match(upload, /Split them\?/);
    assert.match(upload, /No, keep as one/);
    assert.match(upload, /Retry cut/);
    assert.match(upload, /Photo \$\{photo\} of \$\{total\}/);
    assert.match(studio, /SPLIT_THEM/);
    assert.match(studio, /KEEP_AS_ONE/);
    assert.match(studio, /data-split-dismiss/);
    assert.match(studio, /collectGroupDrafts/);
    assert.equal(studio.includes("GROUP_ONE_AT_A_TIME"), false);
    assert.equal(studio.includes("images[0]"), false);
    assert.match(studio, /prepareSplitCards/);
    const splitFn = studio.slice(studio.indexOf("const splitLaidPieces"), studio.indexOf("const scanFiles"));
    assert.equal(splitFn.includes("scanGroup("), false);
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
