import { LookCollage } from "@/components/closet/look-collage";
import { sectionRows, visibleDetectors, type Way } from "@/lib/detectors";
import { ideaTitle, looksHereLine, pieceLine, shownRowTitle } from "@/lib/look-collage";
import type { Garment, Occasion, Season } from "@/lib/types";
import { PlateRack } from "@/components/closet/plate-rack";

const OCCASION_LABEL: Record<Occasion, string> = {
  weekday: "Weekday",
  out: "Out",
  weekend: "Weekend",
  travel: "Travel",
  comfy: "Comfy",
};

const NOTE = "Not enough of your pieces for this here yet.";

/**
 * One rack card: the jacket-first collage (its own 1:1.28 box, nothing clipped, the jacket on
 * top) inside the card's single button, then CD's caption under it: a serif title and the
 * one-line piece list. The card surface (CD .card) is .plate-rack-card in styles.css.
 */
type ChapterId = Occasion | string;

type OpenPlate = (pieces: Garment[], occasion: ChapterId, el: HTMLElement) => void;

function chapterName(occasion: ChapterId, chapterLabel?: string): string {
  if (chapterLabel) return chapterLabel;
  if (occasion in OCCASION_LABEL) return OCCASION_LABEL[occasion as Occasion];
  return occasion;
}

export type ProjectedLook = { show: Garment[]; base: Garment[]; warning?: string | null };

function PlateCard({
  look,
  base,
  warning,
  occasion,
  onOpen,
}: {
  look: Garment[];
  base: Garment[];
  warning?: string | null;
  occasion: ChapterId;
  onOpen?: OpenPlate;
}) {
  return (
    <div className="w-full" data-detector-card>
      <button
        type="button"
        onClick={(e) => onOpen?.(base, occasion, e.currentTarget)}
        aria-label={`Open ${pieceLine(look).replaceAll(" · ", ", ")}`}
        className="block w-full text-left focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-ink"
      >
        <LookCollage pieces={look} />
        <p className="mt-3 font-editorial text-[19px] leading-tight tracking-tight">{ideaTitle(look)}</p>
        <p className="mt-1 text-xs leading-snug text-ink-soft">{pieceLine(look)}</p>
      </button>
      {warning ? (
        <p data-weather-warned className="mt-1 text-xs text-ink">
          {warning}
        </p>
      ) : null}
    </div>
  );
}

function Chapter({
  title,
  occasion,
  looks,
  chapterLabel,
  project,
  onOpen,
}: {
  title: string;
  occasion: ChapterId;
  looks: Garment[][];
  /** Chip label for this chapter. Falls back to the stored occasion name. */
  chapterLabel?: string;
  project?: (look: Garment[]) => ProjectedLook;
  onOpen?: OpenPlate;
}) {
  if (looks.length < 1) return null;
  return (
    <div>
      <p className="mt-3 micro text-ink-soft">{chapterName(occasion, chapterLabel)}</p>
      <PlateRack label={`${title} outfits`} looks={looks}>
        {looks.map((look, index) => {
          const projected = project?.(look) ?? { show: look, base: look };
          return (
            <PlateCard
              key={`${occasion}:${index}`}
              look={projected.show}
              base={projected.base}
              warning={projected.warning}
              occasion={occasion}
              onOpen={onOpen}
            />
          );
        })}
      </PlateRack>
      {looks.length < 3 ? (
        <p data-way-short className="mt-3 text-sm text-ink-soft">{looksHereLine(looks.length)}</p>
      ) : null}
    </div>
  );
}

/**
 * Ways this closet can dress. A short way shows what it has and says so. A way with no look is
 * not rendered. The rows come from sectionRows, the same lists the Lookbook header counts.
 */
export function DetectorSections({
  garments,
  ways,
  occasion = "weekday",
  chapterLabel,
  season = "fall",
  color = null,
  activeId = null,
  onOpen,
  project,
}: {
  garments: Garment[];
  ways?: Way[];
  occasion?: ChapterId;
  /** Selected family chip. The rows key off `occasion`, which is that family. */
  chapterLabel?: string;
  season?: Season;
  color?: string | null;
  activeId?: string | null;
  onOpen?: OpenPlate;
  /** Edited ids for the card. Opening still passes the original pieces. */
  project?: (look: Garment[]) => ProjectedLook;
}) {
  const found = ways ?? visibleDetectors(garments, { occasion, season, color });
  const { usual, rows } = sectionRows(found, occasion, activeId);
  if (usual) {
    const looks = rows[0]?.looks ?? [];
    if (looks.length < 3) {
      return (
        <div data-detectors className="mt-8">
          <p data-usual-reason className="text-sm text-ink-soft">
            {usual.reason || NOTE}
          </p>
        </div>
      );
    }
    return (
      <div data-detectors className="mt-8 space-y-6">
        <section>
          <h2 className="font-editorial text-2xl tracking-tight">Your usual</h2>
          <PlateRack label="Your usual outfits" looks={looks.map((plate) => plate.look)}>
            {looks.map((plate, index) => {
              const projected = project?.(plate.look) ?? { show: plate.look, base: plate.look };
              return (
                <PlateCard
                  key={`usual:${index}`}
                  look={projected.show}
                  base={projected.base}
                  warning={projected.warning}
                  occasion={plate.occasion}
                  onOpen={onOpen}
                />
              );
            })}
          </PlateRack>
        </section>
      </div>
    );
  }
  return (
    <div data-detectors className="mt-8 space-y-6">
      {rows.map((row) => {
        const looks = row.looks.map((plate) => plate.look);
        const heading = shownRowTitle(row.title, looks);
        return (
          <section key={row.id}>
            <h2 className="font-editorial text-2xl tracking-tight">{heading}</h2>
            <Chapter
              title={heading}
              occasion={occasion}
              chapterLabel={chapterLabel}
              looks={looks}
              project={project}
              onOpen={onOpen}
            />
          </section>
        );
      })}
    </div>
  );
}
