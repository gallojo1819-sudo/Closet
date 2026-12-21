import { signOutAccount } from "@/lib/cloud/account";
import { BETA_CLOSED } from "@/lib/auth/beta-access";

/** Full-screen invite gate. A denied signed-in user sees no closet pieces. */
export function BetaClosedGate() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-paper px-6 text-ink">
      <p className="micro text-ink-soft">Closet</p>
      <h1 className="mt-2 max-w-md text-center font-editorial text-3xl tracking-tight md:text-4xl">
        {BETA_CLOSED}
      </h1>
      <button
        type="button"
        onClick={() => void signOutAccount()}
        className="mt-8 h-11 border border-hairline px-6 text-sm"
      >
        Sign out
      </button>
    </div>
  );
}

export function BetaAccessPending() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-paper px-6 text-ink">
      <p className="micro text-ink-soft">Checking invite…</p>
    </div>
  );
}
