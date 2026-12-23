import { useState } from "react";
import { Scissors } from "lucide-react";
import { TailorCheckSheet } from "@/components/tailor-check/tailor-check-sheet";
import { useAccount } from "@/lib/cloud/account";
import { TAILOR_BUTTON_LABEL, TAILOR_SIGN_IN_LABEL } from "@/lib/tailor-check/copy";
import { cn } from "@/lib/utils";

/** Entry beside Check my fit. Signed out matches that button's disabled sign-in label. */
export function TailorCheckButton({
  className,
  auth,
}: {
  className?: string;
  /** Tests pass this. Live pages read the account. */
  auth?: "in" | "out" | "pending";
}) {
  const [open, setOpen] = useState(false);
  const account = useAccount();
  const gate = auth ?? (account.pending ? "pending" : account.user ? "in" : "out");
  if (gate === "pending") return null;
  if (gate === "out") {
    return (
      <button
        type="button"
        data-tailor-check-signed-out
        aria-label={TAILOR_SIGN_IN_LABEL}
        disabled
        className={cn(
          "inline-flex h-11 min-h-[44px] shrink-0 items-center gap-2 border border-hairline px-4 text-sm text-ink-soft opacity-60",
          className,
        )}
      >
        {TAILOR_SIGN_IN_LABEL}
      </button>
    );
  }
  return (
    <>
      <button
        type="button"
        data-tailor-check
        onClick={() => setOpen(true)}
        className={cn(
          "inline-flex h-11 min-h-[44px] shrink-0 items-center gap-2 border border-ink bg-ink px-4 text-sm font-medium text-paper",
          className,
        )}
      >
        <Scissors className="size-4" aria-hidden />
        {TAILOR_BUTTON_LABEL}
      </button>
      {open ? <TailorCheckSheet onClose={() => setOpen(false)} /> : null}
    </>
  );
}
