import { memo, useEffect, useRef, useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { GarmentImg } from "@/components/closet/gimg";
import { OnMePanel } from "@/components/closet/on-me";
import { PALETTE } from "@/lib/color";
import { styleNotes } from "@/lib/garment-notes";
import { displayName } from "@/lib/piece-label";
import { shownField } from "@/lib/piece-sheet";
import { needsReprintTile, REPRINT_CAPTION } from "@/lib/plate";
import { noteSheetRender } from "@/lib/sheet-profile";
import { categoriesForMode, subtypeIsTile, tileFor, tilesForMode } from "@/lib/type-tiles";
import { useCurrentWardrobeMode } from "@/lib/wardrobe-mode";
import type { Category, Garment } from "@/lib/types";
import { useDebouncedCommit } from "@/lib/use-debounced-commit";
import { cn } from "@/lib/utils";

const fieldClass =
  "mt-1 w-full border border-hairline bg-transparent px-2 py-1 text-ink focus:border-hairline-strong focus:outline-none";

function tileClass(on: boolean) {
  return cn(
    "min-h-11 border px-3 py-2 text-xs",
    on ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft",
  );
}

export const NameField = memo(function NameField({
  name,
  garmentId,
  autoFocus,
  onCommit,
}: {
  name: string;
  garmentId: string;
  autoFocus: boolean;
  onCommit: (value: string) => void;
}) {
  noteSheetRender("name");
  const [draft, setDraft] = useState(name);
  const [focused, setFocused] = useState(false);
  const { schedule, flush, cancel, adopt } = useDebouncedCommit(onCommit);
  const nameRef = useRef(name);
  nameRef.current = name;
  useEffect(() => {
    setDraft(nameRef.current);
    setFocused(false);
    adopt(nameRef.current);
  }, [garmentId, adopt]);
  useEffect(() => {
    if (!focused) {
      setDraft(name);
      adopt(name);
    }
  }, [name, focused, adopt]);
  return (
    <label className="block">
      <span className="inline-flex items-center gap-1 text-xs text-ink-soft">
        <Pencil className="size-3" aria-hidden="true" />
        Name
      </span>
      <input
        value={shownField(name, draft, focused)}
        onChange={(e) => {
          setDraft(e.target.value);
          schedule(e.target.value);
        }}
        onFocus={(e) => {
          setFocused(true);
          setDraft(name);
          e.currentTarget.select();
        }}
        onBlur={() => {
          setFocused(false);
          const next = draft.trim();
          if (!next || next === name.trim()) {
            cancel();
            setDraft(name);
            return;
          }
          flush();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        autoFocus={autoFocus}
        aria-label="Name"
        className={cn(fieldClass, "font-editorial text-3xl tracking-tight")}
      />
    </label>
  );
});

export const MakeField = memo(function MakeField({
  notes,
  garmentId,
  nameOffer,
  canPrint,
  matching,
  onCommit,
  onMatch,
  onAcceptOffer,
}: {
  notes: string;
  garmentId: string;
  nameOffer: { name: string } | null;
  canPrint: boolean;
  matching: boolean;
  onCommit: (value: string) => void;
  onMatch: (value: string) => void;
  onAcceptOffer: () => void;
}) {
  noteSheetRender("make");
  const stored = styleNotes(notes);
  const [draft, setDraft] = useState(stored);
  const [focused, setFocused] = useState(false);
  const { schedule, flush, adopt } = useDebouncedCommit(onCommit);
  const notesRef = useRef(notes);
  notesRef.current = notes;
  useEffect(() => {
    const next = styleNotes(notesRef.current);
    setDraft(next);
    setFocused(false);
    adopt(next);
  }, [garmentId, adopt]);
  useEffect(() => {
    if (!focused) {
      const next = styleNotes(notes);
      setDraft(next);
      adopt(next);
    }
  }, [notes, focused, adopt]);
  return (
    <div>
      <p className="text-xs text-ink-soft">Style / make</p>
      <div className="mt-1 space-y-2">
        <textarea
          value={shownField(stored, draft, focused)}
          onChange={(e) => {
            setDraft(e.target.value);
            schedule(e.target.value);
          }}
          onFocus={() => {
            setFocused(true);
            setDraft(stored);
          }}
          onBlur={() => {
            setFocused(false);
            flush();
          }}
          rows={3}
          aria-label="Style / make"
          placeholder="Gurkha, cable knit, extended waist…"
          className="w-full border border-hairline bg-card px-2 py-2 text-sm leading-relaxed"
        />
        {nameOffer && (
          <button
            type="button"
            onClick={onAcceptOffer}
            className="min-h-11 border border-hairline px-3 py-2 text-xs text-ink-soft hover:border-hairline-strong"
          >
            Use as name?
          </button>
        )}
        {canPrint && (
          <button
            type="button"
            disabled={matching}
            onClick={() => onMatch(draft)}
            className="inline-flex min-h-11 items-center gap-2 border border-hairline px-3 py-2 text-xs text-ink-soft hover:border-hairline-strong disabled:opacity-40"
          >
            {matching && <Loader2 className="size-3 animate-spin" />}
            {matching ? "Matching…" : "Match cover to this"}
          </button>
        )}
        <p className="text-sm text-ink-soft">Cover follows the description. Original photo stays.</p>
      </div>
    </div>
  );
});

export const ColorField = memo(function ColorField({
  color,
  garmentId,
  canPrint,
  recoloring,
  coverNote,
  coverError,
  onCommit,
  onUpdateCover,
}: {
  color: string;
  garmentId: string;
  canPrint: boolean;
  recoloring: boolean;
  coverNote: string | null;
  coverError: string | null;
  onCommit: (value: string) => void;
  onUpdateCover: (color: string) => void;
}) {
  noteSheetRender("color");
  const [draft, setDraft] = useState(color);
  const [focused, setFocused] = useState(false);
  const { schedule, flush, adopt } = useDebouncedCommit(onCommit);
  const colorRef = useRef(color);
  colorRef.current = color;
  useEffect(() => {
    setDraft(colorRef.current);
    setFocused(false);
    adopt(colorRef.current);
  }, [garmentId, adopt]);
  useEffect(() => {
    if (!focused) {
      setDraft(color);
      adopt(color);
    }
  }, [color, focused, adopt]);
  const shown = shownField(color, draft, focused);
  return (
    <div>
      <p className="text-xs text-ink-soft">Color</p>
      <div className="mt-1 space-y-2">
        <div className="flex flex-wrap gap-1">
          {PALETTE.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => onCommit(chip)}
              className={tileClass(shown === chip)}
            >
              {chip}
            </button>
          ))}
        </div>
        <input
          value={shown}
          onChange={(e) => {
            setDraft(e.target.value);
            schedule(e.target.value);
          }}
          onFocus={() => {
            setFocused(true);
            setDraft(color);
          }}
          onBlur={() => {
            setFocused(false);
            flush();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          aria-label="Color"
          placeholder="maroon"
          className="h-11 w-40 border border-hairline bg-card px-2 text-sm"
        />
        {canPrint && (
          <button
            type="button"
            disabled={recoloring}
            onClick={() => onUpdateCover(focused ? draft : color)}
            className="inline-flex min-h-11 items-center gap-2 border border-hairline px-3 py-2 text-xs text-ink-soft hover:border-hairline-strong disabled:opacity-40"
          >
            {recoloring && <Loader2 className="size-3 animate-spin" />}
            {recoloring ? "Recoloring…" : "Update cover"}
          </button>
        )}
        {coverNote && <p className="text-sm text-ink-soft">{coverNote}</p>}
        {coverError && <p className="text-sm text-accent">{coverError}</p>}
      </div>
    </div>
  );
});

const SubtypeField = memo(function SubtypeField({
  subtype,
  garmentId,
  onCommit,
  cancelRef,
}: {
  subtype: string;
  garmentId: string;
  onCommit: (value: string) => void;
  cancelRef: { current: (() => void) | null };
}) {
  noteSheetRender("subtype");
  const [draft, setDraft] = useState(subtype);
  const [focused, setFocused] = useState(false);
  const { schedule, flush, cancel, adopt } = useDebouncedCommit(onCommit);
  cancelRef.current = cancel;
  const subtypeRef = useRef(subtype);
  subtypeRef.current = subtype;
  useEffect(
    () => () => {
      cancelRef.current = null;
    },
    [cancelRef],
  );
  useEffect(() => {
    setDraft(subtypeRef.current);
    setFocused(false);
    adopt(subtypeRef.current);
  }, [garmentId, adopt]);
  useEffect(() => {
    if (!focused) {
      setDraft(subtype);
      adopt(subtype);
    }
  }, [subtype, focused, adopt]);
  return (
    <label className="block">
      <span className="text-xs text-ink-soft">Other</span>
      <input
        value={shownField(subtype, draft, focused)}
        onChange={(e) => {
          setDraft(e.target.value);
          schedule(e.target.value);
        }}
        onFocus={() => {
          setFocused(true);
          setDraft(subtype);
        }}
        onBlur={() => {
          setFocused(false);
          flush();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        aria-label="Subtype"
        placeholder="gurkha"
        className="mt-1 h-11 w-full border border-hairline bg-card px-2 text-sm"
      />
    </label>
  );
});

export const TypeTiles = memo(function TypeTiles({
  category,
  subtype,
  garmentId,
  onCategory,
  onSubtype,
  onSubtypeText,
}: {
  category: Category;
  subtype: string;
  garmentId: string;
  onCategory: (category: Category) => void;
  onSubtype: (subtype: string) => void;
  onSubtypeText: (subtype: string) => void;
}) {
  noteSheetRender("type");
  const mode = useCurrentWardrobeMode();
  const tiles = tilesForMode(category, mode);
  const categories = categoriesForMode(mode);
  const [otherOpen, setOtherOpen] = useState(() => !subtypeIsTile(category, subtype, mode) && subtype.trim().length > 0);
  const cancelRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    setOtherOpen(!subtypeIsTile(category, subtype, mode) && subtype.trim().length > 0);
  }, [garmentId, category, subtype, mode]);
  return (
    <div data-type-tiles data-type-current={category} className="space-y-3">
      <div>
        <p className="text-xs text-ink-soft">Type</p>
        <div className="mt-1 flex flex-wrap gap-1">
          {categories.map((item) => (
            <button
              key={item.value}
              type="button"
              data-type-category={item.value}
              aria-pressed={category === item.value}
              onClick={() => onCategory(item.value)}
              className={tileClass(category === item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      {category !== "other" && (
        <div>
          <p className="text-xs text-ink-soft">Subtype</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {tiles.map((tile) => {
              const on = !otherOpen && tileFor(category, subtype, mode) === tile.value;
              return (
                <button
                  key={tile.value}
                  type="button"
                  data-type-subtype={tile.value}
                  aria-pressed={on}
                  onClick={() => {
                    cancelRef.current?.();
                    setOtherOpen(false);
                    onSubtype(tile.value);
                  }}
                  className={tileClass(on)}
                >
                  {tile.label}
                </button>
              );
            })}
            <button
              type="button"
              data-type-other
              aria-pressed={otherOpen}
              onClick={() => setOtherOpen(true)}
              className={tileClass(otherOpen)}
            >
              Other…
            </button>
          </div>
        </div>
      )}
      {otherOpen && (
        <SubtypeField subtype={subtype} garmentId={garmentId} onCommit={onSubtypeText} cancelRef={cancelRef} />
      )}
    </div>
  );
});

export const PiecePhoto = memo(function PiecePhoto({
  garment,
  view,
  coverTick,
  originalSrc,
}: {
  garment: Garment;
  view: "print" | "original" | "me";
  coverTick: number;
  originalSrc: string | null;
}) {
  noteSheetRender("cover");
  if (view === "me") return <OnMeBridge garment={garment} />;
  return (
    <div className="bg-paper-deep aspect-page" style={{ viewTransitionName: `piece-${garment.id}` }}>
      <PhotoBody garment={garment} view={view} coverTick={coverTick} originalSrc={originalSrc} />
    </div>
  );
});

function OnMeBridge({ garment }: { garment: Garment }) {
  return <OnMePanel pieces={[garment]} />;
}

function PhotoBody({
  garment,
  view,
  coverTick,
  originalSrc,
}: {
  garment: Garment;
  view: "print" | "original";
  coverTick: number;
  originalSrc: string | null;
}) {
  if (view === "print" && needsReprintTile(garment)) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-paper-deep px-6 text-center">
        <p className="font-editorial text-2xl tracking-tight">{displayName(garment)}</p>
        <p className="mt-3 text-xs text-ink-soft">{REPRINT_CAPTION}</p>
      </div>
    );
  }
  if (view === "print") {
    return (
      <GarmentImg
        key={`cover-${garment.id}-${coverTick}`}
        garment={garment}
        thumb={false}
        eager
        separate
        className="h-full w-full object-contain p-[8%]"
      />
    );
  }
  if (originalSrc) {
    return <img src={originalSrc} alt={garment.name} className="h-full w-full object-contain p-[8%]" />;
  }
  return <div className="h-full w-full" aria-hidden />;
}
