import { useRef, useState } from "react";
import { NameField, TypeTiles } from "@/components/closet/detail-fields";
import { Button } from "@/components/ui/button";
import { markManual } from "@/lib/manual-fields";
import { CUT_FAILED_NOTE, RETRY_CUT, groupCutLine, type GroupCard } from "@/lib/group-upload";
import type { Category, ManualField } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * N cards from one group photo. Keep or drop, edit the name and the type,
 * then add. Nothing is written until Add.
 */
export function GroupReview({
  cards,
  busy,
  onAdd,
  onCancel,
  onRetry,
}: {
  cards: GroupCard[];
  busy?: boolean;
  onAdd: (kept: GroupCard[]) => void;
  onCancel: () => void;
  onRetry?: (index: number) => void;
}) {
  const [rows, setRows] = useState(cards);
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const baseline = useRef(new Map(cards.map((card) => [card.index, card.item])));

  const update = (index: number, patch: Partial<GroupCard["item"]>) => {
    setRows((cur) => {
      const next = cur.map((row) => {
        if (row.index !== index) return row;
        const item = { ...row.item, ...patch };
        const base = baseline.current.get(index);
        const changed: ManualField[] = [];
        if (base && item.name !== base.name) changed.push("name");
        if (base && item.category !== base.category) changed.push("category");
        if (base && item.subtype !== base.subtype) changed.push("subtype");
        const marked = markManual({} as { manualFields?: ManualField[] }, changed);
        return { ...row, item, manualFields: marked.manualFields };
      });
      rowsRef.current = next;
      return next;
    });
  };

  const toggle = (index: number) => {
    setRows((cur) => {
      const next = cur.map((row) => (row.index === index ? { ...row, kept: !row.kept } : row));
      rowsRef.current = next;
      return next;
    });
  };

  const kept = rows.filter((row) => row.kept).length;
  const addLabel = `Add ${kept} ${kept === 1 ? "piece" : "pieces"}`;

  return (
    <section data-group-review className="space-y-4 border border-hairline bg-card p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-editorial text-3xl tracking-tight">These pieces</h2>
          <p className="mt-1 text-sm text-ink-soft">Nothing is saved until you add them.</p>
          {groupCutLine(rows) ? (
            <p data-group-cut-line className="mt-1 text-sm text-ink-soft">
              {groupCutLine(rows)}
            </p>
          ) : null}
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            data-group-add
            disabled={busy || kept === 0}
            onClick={() => {
              if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
              onAdd(rowsRef.current.filter((row) => row.kept));
            }}
          >
            {addLabel}
          </Button>
          <Button type="button" variant="ghost" data-group-cancel disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
      <ul className="grid grid-cols-1 gap-4">
        {rows.map((row) => {
          const tags = [row.item.material, ...row.item.colors].filter(Boolean).join(" · ");
          return (
            <li
              key={row.index}
              data-group-card={row.index}
              className={cn("space-y-3 border border-hairline p-3", !row.kept && "opacity-40")}
            >
              <div className="bg-paper-deep aspect-page">
                <img
                  src={row.failed ? row.original || row.cutout : row.cutout || row.original}
                  alt={row.item.name}
                  className="h-full w-full object-contain p-[8%]"
                />
              </div>
              {row.failed ? (
                <div className="space-y-2">
                  <p data-group-failed className="text-sm text-ink-soft">
                    {CUT_FAILED_NOTE}
                  </p>
                  {onRetry ? (
                    <button
                      type="button"
                      data-group-retry={row.index}
                      disabled={busy}
                      onClick={() => onRetry(row.index)}
                      className="min-h-11 border border-hairline px-3 py-2 text-sm"
                    >
                      {RETRY_CUT}
                    </button>
                  ) : null}
                </div>
              ) : null}
              <div className="[&_input]:text-lg">
                <NameField
                  name={row.item.name}
                  garmentId={`group-${row.index}`}
                  autoFocus={false}
                  onCommit={(name) => {
                    const next = name.replace(/\s+/g, " ").trim().slice(0, 48);
                    if (next) update(row.index, { name: next });
                  }}
                />
              </div>
              <TypeTiles
                category={row.item.category}
                subtype={row.item.subtype}
                garmentId={`group-${row.index}`}
                onCategory={(category: Category) =>
                  update(row.index, {
                    category,
                    subtype: category === row.item.category ? row.item.subtype : "",
                    slot: slotFor(category),
                  })
                }
                onSubtype={(subtype) => update(row.index, { subtype })}
                onSubtypeText={(subtype) => update(row.index, { subtype })}
              />
              {tags ? (
                <p data-group-tags className="text-xs text-ink-soft">
                  {tags}
                </p>
              ) : null}
              <button
                type="button"
                data-group-keep={row.index}
                aria-pressed={row.kept}
                onClick={() => toggle(row.index)}
                className="min-h-11 border border-hairline px-3 py-2 text-sm"
              >
                {row.kept ? "Keep" : "Drop"}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function slotFor(category: Category): GroupCard["item"]["slot"] {
  switch (category) {
    case "bottom":
      return "bottom";
    case "footwear":
      return "footwear";
    case "outerwear":
      return "outerwear";
    case "accessory":
      return "accessory";
    case "top":
    case "dress":
    case "other":
      return "top";
    default: {
      const neverCategory: never = category;
      return neverCategory;
    }
  }
}
