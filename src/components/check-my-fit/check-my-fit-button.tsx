import { useState } from "react";
import { Camera } from "lucide-react";
import { CheckMyFitSheet } from "@/components/check-my-fit/check-my-fit-sheet";
import { cn } from "@/lib/utils";

/** The prominent entry. Opens the same sheet the dock camera opens, in fit mode. */
export function CheckMyFitButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-check-my-fit
        onClick={() => setOpen(true)}
        className={cn(
          "inline-flex h-11 min-h-[44px] shrink-0 items-center gap-2 border border-ink bg-ink px-4 text-sm font-medium text-paper",
          className,
        )}
      >
        <Camera className="size-4" aria-hidden />
        Check my fit
      </button>
      {open ? <CheckMyFitSheet mode="fit" onClose={() => setOpen(false)} /> : null}
    </>
  );
}
