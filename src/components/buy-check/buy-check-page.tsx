import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { OutfitCards } from "@/components/buy-check/outfit-cards";
import { OverlapRow } from "@/components/buy-check/overlap-row";
import { PiecePicker } from "@/components/buy-check/piece-picker";
import { PhotoSourceInputs } from "@/components/ui/photo-source";
import { TODAY_SEASON_KEY } from "@/lib/daily-pick";
import { dataUrlToBlob, prepareClipboardFiles } from "@/lib/images";
import { imageFilesFromList } from "@/lib/camera";
import { isUnslottedLock } from "@/lib/style";
import { useCloset } from "@/lib/store";
import { readTodayConditions } from "@/lib/today-season";
import { todayISO } from "@/lib/utils";
import { useCurrentWardrobeMode } from "@/lib/wardrobe-mode";
import { CATEGORIES, type Category } from "@/lib/types";
import { assembleBuyCheck, type BuyCheckResult } from "@/lib/buy-check/check";
import { manualCandidate, withCategory, type BuyCandidate } from "@/lib/buy-check/candidate";
import {
  ASK_CATEGORY,
  BOUGHT_ADD,
  BUY_CHECK_TITLE,
  CHECK_ANOTHER,
  CHECK_THIS,
  CHECKING,
  CHOOSE_PHOTO,
  DROP_HINT,
  MANUAL_NAME,
  outfitHeading,
  TAKE_PHOTO,
} from "@/lib/buy-check/copy";
import { stageBoughtPhoto } from "@/lib/buy-check/handoff";
import { knownBuySeason } from "@/lib/buy-check/outfits";
import { readBuyCrop, readBuyPhoto, type BuyChoice, type BuyRead } from "@/lib/buy-check/read";

type Phase =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "pick"; imageSrc: string; choices: BuyChoice[] }
  | { kind: "manual"; imageSrc: string }
  | { kind: "category"; candidate: BuyCandidate }
  | { kind: "message"; message: string }
  | { kind: "result"; candidate: BuyCandidate; result: BuyCheckResult };

function readSeasonRaw(): string | null {
  try {
    return localStorage.getItem(TODAY_SEASON_KEY);
  } catch {
    return null;
  }
}

export function BuyCheckPage() {
  const garments = useCloset((s) => s.garments);
  const wardrobe = useCurrentWardrobeMode();
  const navigate = useNavigate();
  const camRef = useRef<HTMLInputElement | null>(null);
  const libRef = useRef<HTMLInputElement | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [manualName, setManualName] = useState("");
  const [manualCategory, setManualCategory] = useState<Category>("top");
  const [dragOver, setDragOver] = useState(false);

  const runCheck = useCallback(
    (candidate: BuyCandidate) => {
      if (isUnslottedLock(candidate.piece)) {
        setPhase({ kind: "category", candidate });
        return;
      }
      const today = todayISO();
      const season = knownBuySeason(readSeasonRaw(), today);
      const frozen = readTodayConditions(today);
      const conditions = frozen
        ? { highF: frozen.highF, wet: frozen.wet, windy: frozen.windy }
        : null;
      const result = assembleBuyCheck(candidate, garments, {
        wardrobe,
        season,
        today,
        conditions,
      });
      setPhase({ kind: "result", candidate, result });
    },
    [garments, wardrobe],
  );

  const applyRead = useCallback(
    (read: BuyRead) => {
      switch (read.status) {
        case "ready":
          runCheck(read.candidate);
          return;
        case "pick":
          setPhase({ kind: "pick", imageSrc: read.imageSrc, choices: read.choices });
          return;
        case "manual":
          setManualName("");
          setManualCategory("top");
          setPhase({ kind: "manual", imageSrc: read.imageSrc });
          return;
        case "message":
          setPhase({ kind: "message", message: read.message });
          return;
        default: {
          const neverRead: never = read;
          return neverRead;
        }
      }
    },
    [runCheck],
  );

  const runFile = useCallback(
    async (file: File) => {
      setPhase({ kind: "loading" });
      const read = await readBuyPhoto(file);
      applyRead(read);
    },
    [applyRead],
  );

  const runCrop = useCallback(
    async (src: string) => {
      setPhase({ kind: "loading" });
      const read = await readBuyCrop(src);
      applyRead(read);
    },
    [applyRead],
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = imageFilesFromList(
        [...(e.clipboardData?.items ?? [])]
          .filter((i) => i.type.startsWith("image/"))
          .map((i) => i.getAsFile())
          .filter((f): f is File => !!f),
      );
      if (!files.length) return;
      e.preventDefault();
      void (async () => {
        const prepared = await prepareClipboardFiles(files);
        const file = prepared.ready[0];
        if (file) await runFile(file);
      })();
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [runFile]);

  const reset = () => {
    setPhase({ kind: "idle" });
    setManualName("");
  };

  const showOutfits =
    phase.kind === "result" && phase.result.verdict.verdict !== "none";

  return (
    <div
      className="mx-auto max-w-3xl px-4 py-8 md:px-6 md:py-12 rise pb-[max(5rem,env(safe-area-inset-bottom))]"
      data-buy-check
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = imageFilesFromList(e.dataTransfer.files)[0];
        if (file) void runFile(file);
      }}
    >
      <p className="micro text-ink-soft">Against the clothes you own.</p>
      <h1 className="mt-2 font-editorial text-4xl md:text-5xl tracking-tight">{BUY_CHECK_TITLE}</h1>

      {phase.kind === "idle" && (
        <div
          className={`mt-8 border border-hairline p-6 ${dragOver ? "border-hairline-strong" : ""}`}
          data-buy-drop
        >
          <p className="text-ink-soft">{DROP_HINT}</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              className="inline-flex h-12 min-h-11 items-center justify-center bg-accent px-5 text-sm text-paper"
              onClick={() => camRef.current?.click()}
            >
              {TAKE_PHOTO}
            </button>
            <button
              type="button"
              className="inline-flex h-12 min-h-11 items-center justify-center border border-hairline px-5 text-sm text-ink hover:border-hairline-strong"
              onClick={() => libRef.current?.click()}
            >
              {CHOOSE_PHOTO}
            </button>
          </div>
          <PhotoSourceInputs camRef={camRef} libRef={libRef} onFile={(file) => void runFile(file)} />
        </div>
      )}

      {phase.kind === "loading" && (
        <p className="mt-8 text-ink-soft" data-buy-loading>
          {CHECKING}
        </p>
      )}

      {phase.kind === "pick" && (
        <div className="mt-8">
          <PiecePicker choices={phase.choices} onPick={(src) => void runCrop(src)} />
        </div>
      )}

      {phase.kind === "manual" && (
        <form
          className="mt-8 space-y-4"
          data-buy-manual
          onSubmit={(e) => {
            e.preventDefault();
            runCheck(manualCandidate({ name: manualName, category: manualCategory }, phase.imageSrc));
          }}
        >
          <img src={phase.imageSrc} alt="" className="max-h-64 object-contain photo-ground" />
          <label className="block text-sm">
            {ASK_CATEGORY}
            <select
              className="mt-1 block h-11 w-full border border-hairline bg-paper px-3"
              value={manualCategory}
              onChange={(e) => setManualCategory(e.target.value as Category)}
            >
              {CATEGORIES.filter((c) => c !== "other").map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            {MANUAL_NAME}
            <input
              className="mt-1 block h-11 w-full border border-hairline bg-paper px-3"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
            />
          </label>
          <button type="submit" className="inline-flex h-11 items-center bg-accent px-4 text-sm text-paper">
            {CHECK_THIS}
          </button>
        </form>
      )}

      {phase.kind === "category" && (
        <form
          className="mt-8 space-y-4"
          data-buy-category
          onSubmit={(e) => {
            e.preventDefault();
            runCheck(withCategory(phase.candidate, manualCategory));
          }}
        >
          <p>{ASK_CATEGORY}</p>
          <select
            className="block h-11 w-full border border-hairline bg-paper px-3"
            value={manualCategory}
            onChange={(e) => setManualCategory(e.target.value as Category)}
          >
            {CATEGORIES.filter((c) => c !== "other").map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button type="submit" className="inline-flex h-11 items-center bg-accent px-4 text-sm text-paper">
            {CHECK_THIS}
          </button>
        </form>
      )}

      {phase.kind === "message" && (
        <div className="mt-8 space-y-4" data-buy-message>
          <p>{phase.message}</p>
          <button
            type="button"
            className="inline-flex h-11 items-center border border-hairline px-4 text-sm text-ink-soft hover:border-hairline-strong"
            onClick={reset}
          >
            {CHECK_ANOTHER}
          </button>
        </div>
      )}

      {phase.kind === "result" && (
        <div className="mt-8 space-y-8" data-buy-result>
          <div data-buy-verdict={phase.result.verdict.verdict}>
            <p className="font-editorial text-3xl tracking-tight">{phase.result.verdict.headline}</p>
            <p className="mt-2 text-ink-soft">{phase.result.verdict.why}</p>
          </div>
          <div>
            <p className="text-sm text-ink">{phase.result.overlap.line}</p>
            {phase.result.overlap.closeLine && (
              <p className="mt-1 text-sm text-ink-soft">{phase.result.overlap.closeLine}</p>
            )}
            <div className="mt-3">
              <OverlapRow candidate={phase.candidate} matches={phase.result.overlap.same} />
            </div>
          </div>
          {showOutfits && (
            <div>
              <p className="text-sm text-ink">{outfitHeading(phase.result.outfits.looks.length)}</p>
              <div className="mt-3">
                <OutfitCards piecesByLook={phase.result.outfits.piecesByLook} />
              </div>
            </div>
          )}
          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              className="inline-flex h-12 min-h-11 items-center justify-center bg-accent px-5 text-sm text-paper"
              onClick={() => {
                void (async () => {
                  const blob = dataUrlToBlob(phase.candidate.imageSrc);
                  await stageBoughtPhoto(blob);
                  await navigate({ to: "/add" });
                })();
              }}
            >
              {BOUGHT_ADD}
            </button>
            <button
              type="button"
              className="inline-flex h-12 min-h-11 items-center justify-center border border-hairline px-5 text-sm text-ink hover:border-hairline-strong"
              onClick={reset}
            >
              {CHECK_ANOTHER}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
