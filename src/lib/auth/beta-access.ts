/**
 * Invite allowlist. Pure: no Supabase, no TanStack. The server reads env; the client never
 * decides a tier from an email it typed. Owner list wins over the beta list.
 */

export const BETA_CLOSED = "Private beta — ask Joe for an invite.";

export const DEFAULT_OWNER_EMAILS = ["joe@prereal.com"];

/** Local-dev caller when no Supabase env is set outside production. Treated as owner. */
export const DEV_CALLER_ID = "dev-local";

export type AccessTier = "owner" | "beta" | "denied";

export type AccessEnv = {
  OWNER_EMAILS?: string;
  BETA_ALLOWED_EMAILS?: string;
};

export function parseEmailList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
}

export function ownerEmails(env: AccessEnv | NodeJS.ProcessEnv | undefined): string[] {
  const listed = parseEmailList(env?.OWNER_EMAILS);
  return listed.length > 0 ? listed : [...DEFAULT_OWNER_EMAILS];
}

export function betaAllowedEmails(env: AccessEnv | NodeJS.ProcessEnv | undefined): string[] {
  return parseEmailList(env?.BETA_ALLOWED_EMAILS);
}

function normalizeEmail(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

/** Owner list wins. A null or empty email is denied. Case and surrounding space do not matter. */
export function accessTier(
  email: string | null | undefined,
  env: AccessEnv | NodeJS.ProcessEnv | undefined,
): AccessTier {
  const e = normalizeEmail(email);
  if (!e) return "denied";
  if (ownerEmails(env).includes(e)) return "owner";
  if (betaAllowedEmails(env).includes(e)) return "beta";
  return "denied";
}

/** Server-side tier for a verified caller. The local-dev caller is owner so local AI still runs. */
export function callerAccessTier(
  callerId: string | null | undefined,
  email: string | null | undefined,
  env: AccessEnv | NodeJS.ProcessEnv | undefined,
): AccessTier {
  if (callerId === DEV_CALLER_ID) return "owner";
  return accessTier(email, env);
}

export function isAllowedTier(tier: AccessTier | "unknown" | "signed_out" | null | undefined): boolean {
  return tier === "owner" || tier === "beta";
}
