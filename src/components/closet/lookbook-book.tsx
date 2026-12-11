import { useEffect, useRef, useState, type ReactNode } from "react";
import { LookCollage } from "@/components/closet/look-collage";
import { LookSkeleton } from "@/components/closet/look-skeleton";
import { paletteCss, titleColor } from "@/lib/color";
import { nameLeadColor } from "@/lib/garment-color";
import { collageSlots, ideaTitle, leadPiece } from "@/lib/look-collage";
import {
  bookConcept,
  bookSwatchColours,
  chapterKicker,
  jacketOnLine,
  lookNumber,
  lookRangeLabel,
  nextChapter,
  shortBookLine,
} from "@/lib/lookbook-book";
import { pieceLabel } from "@/lib/piece-label";
import { countsAsOuter } from "@/lib/stylist/jackets";
import { occasionLabel, type Garment, type StyleFamily } from "@/lib/types";

export type BookGate = { text: string; occasion: string; season: string };

/**
 * One family as a chapter: cover, numbered spreads, index, next bar.
 * Spread 1 paints at once. The rest wait until they are near the screen.
 */
export function BookView({
  family,
  seasonLabel,
  weatherF,
  measured,
  conditions,
  looks,
  ready,
  weekReason,
  gate,
  pool,
  onOpen,
  onNext,
  onGate,
}: {
  family: StyleFamily;
  seasonLabel: string;
  weatherF?: number;
  measured: boolean;
  conditions?: { wet?: boolean; windy?: boolean };
  looks: Garment[][];
  ready: boolean;
  weekReason: string | null;
  gate?: BookGate | null;
  pool: Garment[];
  onOpen: (pieces: Garment[], el: HTMLElement) => void;
  onNext: (family: StyleFamily) => void;
  onGate?: (occasion: string, season: string) => void;
}) {
  const next = nextChapter(family);
  const kicker = chapterKicker(family, seasonLabel, weatherF, measured);
  const range = lookRangeLabel(looks.length);
  const colours = bookSwatchColours(looks);
  const short = ready && looks.length > 0 && looks.length < 4;

  return (
    <section
      className="book-chapter mx-auto mt-3 w-full max-w-5xl"
      data-book-chapter={family}
      data-book-status={ready ? (looks.length ? "ready" : "empty") : "loading"}
    >
      <header className="border-b border-hairline pb-4">
        <p className="text-[11px] uppercase tracking-[0.14em] text-ink-soft">
          {kicker}
        </p>
        <h2 className="mt-2 font-editorial text-[32px] font-normal leading-none tracking-tight md:text-[40px]">
          {occasionLabel(family)}
        </h2>
        {ready && range ? (
          <p className="mt-1 text-[13px] text-ink-soft">{range}</p>
        ) : null}
        {ready && looks.length > 0 ? (
          <p
            className="mt-2 max-w-xl text-[13px] leading-snug text-ink-soft"
            data-book-concept
          >
            {bookConcept(looks)}
          </p>
        ) : null}
        {ready && looks.length === 0 ? (
          <p
            className="mt-2 max-w-xl text-[13px] text-ink-soft"
            data-book-reason
          >
            {weekReason || "Nothing in this closet is legal for this chapter."}
          </p>
        ) : null}
        {!ready ? (
          <p className="mt-2 text-[13px] text-ink-soft">Finding your looks…</p>
        ) : null}
        {colours.length > 0 ? (
          <div className="mt-2 flex gap-1.5" data-book-swatches>
            {colours.map((color) => (
              <span
                key={color}
                className="inline-block size-[18px] border border-hairline"
                style={{ backgroundColor: paletteCss(color) }}
                title={titleColor(color)}
              />
            ))}
          </div>
        ) : null}
      </header>

      {!ready ? (
        <div className="mt-4 max-w-md" aria-busy="true">
          <LookSkeleton />
        </div>
      ) : (
        <div className="book-grid mt-2" data-book-grid>
          {looks.map((pieces, index) => (
            <LazySpread key={idKey(pieces)} index={index}>
              <BookSpread
                index={index}
                pieces={pieces}
                pool={pool}
                weatherF={weatherF}
                measured={measured}
                conditions={conditions}
                onOpen={onOpen}
              />
            </LazySpread>
          ))}
        </div>
      )}

      {short ? (
        <p className="mt-8 text-sm text-ink-soft" data-book-short>
          {shortBookLine(looks.length, occasionLabel(family), seasonLabel)}
        </p>
      ) : null}

      {ready && gate ? (
        <div className="mt-8 border border-hairline bg-paper px-4 py-6">
          <p className="text-sm text-ink">{gate.text}</p>
          <button
            type="button"
            className="mt-4 border border-hairline px-3 py-2 text-[11px] uppercase tracking-[0.12em] text-ink"
            onClick={() => onGate?.(gate.occasion, gate.season)}
          >
            {`Switch to ${occasionLabel(gate.occasion)} · ${gate.season}`}
          </button>
        </div>
      ) : null}

      {ready && looks.length > 0 ? (
        <>
          <nav
            className="grid grid-cols-4 gap-2 py-5 md:grid-cols-5"
            aria-label="Looks in this chapter"
            data-book-index
          >
            {looks.map((pieces, index) => {
              const n = lookNumber(index);
              const hero = leadPiece(pieces);
              const color = hero ? nameLeadColor(hero.name) : null;
              const label = color ? `${n} ${titleColor(color)}` : n;
              return (
                <a
                  key={idKey(pieces)}
                  href={`#look-${n}`}
                  className="block min-w-0 text-ink"
                >
                  <div className="relative aspect-square overflow-hidden border border-hairline bg-paper-deep">
                    <LookCollage
                      pieces={pieces}
                      thumb
                      className="pointer-events-none absolute inset-0 h-full"
                    />
                  </div>
                  <p className="mt-2 text-[11px] uppercase tracking-[0.12em] text-ink-soft">
                    {label}
                  </p>
                </a>
              );
            })}
          </nav>
          <div
            className="flex flex-wrap items-center justify-between gap-4 border-t border-ink py-4"
            data-book-next
          >
            <p className="text-[11px] uppercase tracking-[0.14em] text-ink-soft">
              {`${looks.length} ${looks.length === 1 ? "look" : "looks"} · ${occasionLabel(family)} · ${seasonLabel}`}
            </p>
            <button
              type="button"
              className="shrink-0 border border-ink px-4 py-2.5 text-[12px] uppercase tracking-[0.1em]"
              onClick={() => onNext(next)}
            >
              {`Next: ${occasionLabel(next)} →`}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}

function BookSpread({
  index,
  pieces,
  pool,
  weatherF,
  measured,
  conditions,
  onOpen,
}: {
  index: number;
  pieces: Garment[];
  pool: Garment[];
  weatherF?: number;
  measured: boolean;
  conditions?: { wet?: boolean; windy?: boolean };
  onOpen: (pieces: Garment[], el: HTMLElement) => void;
}) {
  const n = lookNumber(index);
  const jacket =
    measured && weatherF !== undefined && pieces.some((g) => countsAsOuter(g));
  const order = ["outer", "top", "top2", "bottom", "shoes"];
  const slots = collageSlots(pieces)
    .filter((piece) => piece.slot !== "extra")
    .sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
  const names = slots
    .map((piece) => pieceLabel(piece.g, pool))
    .filter((name) => name.length > 0)
    .join(" · ");
  return (
    <div className="min-w-0">
      <div className="book-plate min-w-0">
        <button
          type="button"
          className="relative block w-full text-left"
          aria-label={ideaTitle(pieces)}
          onClick={(e) => onOpen(pieces, e.currentTarget)}
        >
          <span className="absolute left-2.5 top-2 z-10 text-[11px] uppercase tracking-[0.12em] text-ink-soft">
            {`LOOK ${n}`}
          </span>
          <div className="relative aspect-square overflow-hidden border border-hairline bg-paper-deep">
            <LookCollage
              pieces={pieces}
              size="card"
              eager={index === 0}
              className="absolute inset-0 h-full"
            />
          </div>
        </button>
      </div>
      <div className="book-caption min-w-0">
        <h3 className="mt-1 font-editorial text-[17px] font-normal leading-tight tracking-tight line-clamp-2 break-words max-md:pr-24 md:text-[18px]">
          {ideaTitle(pieces)}
        </h3>
        {names ? (
          <p className="mt-1 text-[12px] leading-none line-clamp-2 break-words max-md:pr-24">
            {names}
          </p>
        ) : null}
        {jacket && weatherF !== undefined ? (
          <p
            className="mt-1 text-[11px] leading-none text-ink-soft"
            data-jacket-on
          >
            {jacketOnLine(weatherF, conditions)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Same square plate and two caption lines as a mounted card, so a later spread does not jump. */
function SpreadSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="relative aspect-square overflow-hidden border border-hairline bg-paper-deep">
        <div className="absolute inset-0">
          <LookSkeleton caption={false} />
        </div>
      </div>
      <div className="skeleton-block mt-1 h-[45px] w-11/12" />
      <div className="skeleton-block mt-1 h-6 w-full" />
      <div className="skeleton-block mt-1 h-[11px] w-2/5" />
    </div>
  );
}

function LazySpread({
  index,
  children,
}: {
  index: number;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(index === 0);
  useEffect(() => {
    if (index === 0) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setOn(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setOn(true);
      },
      { rootMargin: "800px", threshold: 0.01 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [index]);
  const n = lookNumber(index);
  return (
    <section
      ref={ref}
      id={`look-${n}`}
      data-book-spread={n}
      className="min-w-0 scroll-mt-28 border border-hairline p-2.5"
    >
      {on ? children : <SpreadSkeleton />}
    </section>
  );
}

function idKey(pieces: readonly Garment[]): string {
  return pieces
    .map((g) => g.id)
    .sort()
    .join(".");
}
