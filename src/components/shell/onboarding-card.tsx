import { useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { CheckMyFitSheet } from "@/components/check-my-fit/check-my-fit-sheet";
import { useAccount } from "@/lib/cloud/account";
import {
  onboardingStorageKeys,
  onboardingView,
  readOnboardingFlags,
  writeOnboardingFlag,
} from "@/lib/onboarding";
import { useCloset } from "@/lib/store";
import { hasWardrobeChoice, wardrobeOwner, writeWardrobeMode, type WardrobeMode } from "@/lib/wardrobe-mode";
import { WardrobeChoices } from "./wardrobe-choices";

/** Two-step card for an allowed signed-in closet with fewer than 3 real pieces, or step 2 still open. */
export function OnboardingCard() {
  const account = useAccount();
  const hydrated = useCloset((s) => s.hydrated);
  const garments = useCloset((s) => s.garments);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const userId = account.user?.id ?? null;
  const realCount = garments.filter((g) => !g.archived && g.demo !== true).length;
  const [fitOpen, setFitOpen] = useState(false);
  const [tick, setTick] = useState(0);

  const flags = userId ? readOnboardingFlags(userId) : null;
  const view = onboardingView({
    signedIn: Boolean(account.user),
    access: account.access,
    hydrated,
    realCount,
    dismissed: flags?.dismissed ?? false,
    seen: flags?.seen ?? false,
    openedCheck: flags?.openedCheck ?? false,
    openedToday: flags?.openedToday ?? false,
  });

  useEffect(() => {
    if (!userId || !view.show) return;
    writeOnboardingFlag(onboardingStorageKeys(userId).seen);
  }, [userId, view.show]);

  useEffect(() => {
    if (!userId || pathname !== "/") return;
    if (realCount < 3) return;
    writeOnboardingFlag(onboardingStorageKeys(userId).today);
    setTick((n) => n + 1);
  }, [userId, pathname, realCount]);

  void tick;

  if (!view.show || !userId) return null;

  const owner = wardrobeOwner(userId);
  const askWardrobe = !hasWardrobeChoice(owner);
  const chooseWardrobe = (mode: WardrobeMode) => {
    writeWardrobeMode(owner, mode);
    setTick((n) => n + 1);
  };

  const keys = onboardingStorageKeys(userId);

  const dismiss = () => {
    writeOnboardingFlag(keys.done);
    setTick((n) => n + 1);
  };

  const openFit = () => {
    writeOnboardingFlag(keys.check);
    setFitOpen(true);
    setTick((n) => n + 1);
  };

  const openToday = () => {
    writeOnboardingFlag(keys.today);
    setTick((n) => n + 1);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pt-4 md:px-6">
      <div className="relative border border-hairline bg-paper p-5">
        <button
          type="button"
          aria-label="Dismiss"
          onClick={dismiss}
          className="absolute right-3 top-3 micro text-ink-soft"
        >
          ×
        </button>
        <p className="micro text-ink-soft">Getting started</p>
        {askWardrobe ? (
          <div className="mb-4">
            <WardrobeChoices mode={null} onPick={chooseWardrobe} />
          </div>
        ) : null}
        {view.step === 1 ? (
          <>
            <h2 className="mt-1 font-editorial text-2xl tracking-tight">Add your first 3–5 pieces</h2>
            <p className="mt-2 text-sm text-ink-soft">{view.progress}</p>
            <Link
              to="/add"
              className="mt-4 inline-flex h-11 items-center bg-accent px-4 text-sm text-paper"
            >
              Add pieces
            </Link>
          </>
        ) : (
          <>
            <h2 className="mt-1 font-editorial text-2xl tracking-tight">Unlocked</h2>
            <p className="mt-2 text-sm text-ink-soft">{view.progress}</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={openFit}
                className="h-11 bg-accent px-4 text-sm text-paper"
              >
                Try Check My Fit
              </button>
              <Link
                to="/"
                onClick={openToday}
                className="inline-flex h-11 items-center border border-hairline px-4 text-sm"
              >
                Get Today's Look
              </Link>
            </div>
          </>
        )}
        {view.step === 2 ? (
          <button type="button" onClick={dismiss} className="mt-4 micro text-ink-soft">
            Done
          </button>
        ) : null}
      </div>
      {fitOpen ? <CheckMyFitSheet mode="fit" onClose={() => setFitOpen(false)} /> : null}
    </div>
  );
}
