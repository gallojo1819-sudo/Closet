import { useState } from "react";
import { Camera } from "lucide-react";
import { CheckMyFitSheet } from "@/components/check-my-fit/check-my-fit-sheet";
import { useAccount } from "@/lib/cloud/account";
import { cn } from "@/lib/utils";

const CHECK_MY_FIT_SIGN_IN = "Sign in to check my fit";

/** The prominent entry. Opens the same sheet the dock camera opens, in fit mode. Signed out matches the dock camera. */
export function CheckMyFitButton({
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
        data-check-my-fit-signed-out
        aria-label={CHECK_MY_FIT_SIGN_IN}
        disabled
        className={cn(
          "inline-flex h-11 min-h-[44px] shrink-0 items-center gap-2 border border-hairline px-4 text-sm text-ink-soft opacity-60",
          className,
        )}
      >
        {CHECK_MY_FIT_SIGN_IN}
      </button>
    );
  }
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
