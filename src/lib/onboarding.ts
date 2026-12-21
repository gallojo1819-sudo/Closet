/**
 * Empty-closet onboarding. Plain piece counts only: no scores, no ratings.
 * A populated closet that never started the card (the owner's) never sees it.
 */

export const ONBOARDING_PIECE_GOAL = 3;

export type OnboardingAccess = "unknown" | "owner" | "beta" | "denied";

export type OnboardingInput = {
  signedIn: boolean;
  access: OnboardingAccess;
  hydrated: boolean;
  realCount: number;
  dismissed: boolean;
  seen: boolean;
  openedCheck: boolean;
  openedToday: boolean;
};

export type OnboardingView = {
  show: boolean;
  step: 1 | 2;
  progress: string;
  step2Locked: boolean;
};

export function onboardingStorageKeys(userId: string): {
  done: string;
  seen: string;
  check: string;
  today: string;
} {
  return {
    done: `closet.onboarding.done.${userId}`,
    seen: `closet.onboarding.seen.${userId}`,
    check: `closet.onboarding.check.${userId}`,
    today: `closet.onboarding.today.${userId}`,
  };
}

export function onboardingView(input: OnboardingInput): OnboardingView {
  const progress = `${Math.max(0, input.realCount)}/${ONBOARDING_PIECE_GOAL} pieces added`;
  const hidden: OnboardingView = { show: false, step: 1, progress, step2Locked: true };
  if (!input.signedIn || !input.hydrated) return hidden;
  if (input.access !== "owner" && input.access !== "beta") return hidden;
  if (input.dismissed) return hidden;
  const step2Done = input.openedCheck || input.openedToday;
  if (input.realCount >= ONBOARDING_PIECE_GOAL && step2Done) return hidden;
  if (input.realCount >= ONBOARDING_PIECE_GOAL && !input.seen) return hidden;
  const step2Locked = input.realCount < ONBOARDING_PIECE_GOAL;
  return {
    show: true,
    step: step2Locked ? 1 : 2,
    progress,
    step2Locked,
  };
}

function flag(storage: Pick<Storage, "getItem"> | null, key: string): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function readOnboardingFlags(
  userId: string,
  storage?: Pick<Storage, "getItem"> | null,
): { dismissed: boolean; seen: boolean; openedCheck: boolean; openedToday: boolean } {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  const keys = onboardingStorageKeys(userId);
  return {
    dismissed: flag(store, keys.done),
    seen: flag(store, keys.seen),
    openedCheck: flag(store, keys.check),
    openedToday: flag(store, keys.today),
  };
}

export function writeOnboardingFlag(
  key: string,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(key, "1");
  } catch {
    /* private mode */
  }
}
