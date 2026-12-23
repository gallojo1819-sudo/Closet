/**
 * The tailor preview edit prompt. Built on the server from whitelisted call fields.
 * Client free text never enters the prompt. Structural and size/return calls are dropped.
 */
import {
  STRUCTURAL_OBS,
  TAILOR_ACTIONS,
  TAILOR_CALLS_MAX,
  TAILOR_KINDS,
  cleanTailorLine,
  isStructuralTailorCall,
  tailorActionPhrase,
  tailorAmountOk,
  type TailorAction,
  type TailorCall,
  type TailorKind,
} from "./report.ts";

const KIND_SET = new Set<string>(TAILOR_KINDS);
const ACTION_SET = new Set<string>(TAILOR_ACTIONS);

const KIND_LABEL: Record<TailorKind, string> = {
  suit_jacket: "Suit jacket",
  sport_coat: "Sport coat",
  blazer: "Blazer",
  trousers: "Trousers",
  jeans: "Jeans",
  chinos: "Chinos",
  shirt: "Shirt",
  blouse: "Blouse",
  knit: "Knit",
  dress: "Dress",
  skirt: "Skirt",
  jumpsuit: "Jumpsuit",
  coat: "Coat",
  casual_jacket: "Jacket",
  other: "Garment",
};

const PREVIEW_OPEN =
  "Edit this exact mirror photo of this exact person. Keep the same person, face, body, pose, background, lighting, colours, fabrics, patterns and shoes. Change only the clothing fit as follows:";
const PREVIEW_CLOSE =
  "Do not change shoulder width, jacket body length, or anything not listed. Do not slim or reshape the body. Do not add or remove garments. No text.";

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asKind(raw: unknown): TailorKind | null {
  return typeof raw === "string" && KIND_SET.has(raw) ? (raw as TailorKind) : null;
}

function asAction(raw: unknown): TailorAction | null {
  return typeof raw === "string" && ACTION_SET.has(raw) ? (raw as TailorAction) : null;
}

function callText(call: { observation?: unknown; instruction?: unknown; target?: unknown }): string {
  return `${typeof call.observation === "string" ? call.observation : ""} ${typeof call.instruction === "string" ? call.instruction : ""} ${typeof call.target === "string" ? call.target : ""}`;
}

function shoulderAction(action: TailorAction): boolean {
  return action === "narrow_shoulder" || action === "take_in_shoulder";
}

/** Calls the preview may illustrate. Size/return, structural and malformed rows are dropped. */
export function previewableTailorCalls(calls: unknown): TailorCall[] {
  if (!Array.isArray(calls)) return [];
  const out: TailorCall[] = [];
  for (const item of calls) {
    const row = asRecord(item);
    if (!row) continue;
    if (row.fixable !== "tailor") continue;
    const kind = asKind(row.kind);
    const action = asAction(row.action);
    if (!kind || !action) continue;
    if (shoulderAction(action)) continue;
    const observation = typeof row.observation === "string" ? row.observation : "";
    const instruction = typeof row.instruction === "string" ? row.instruction : "";
    const target = typeof row.target === "string" ? row.target : "";
    if (STRUCTURAL_OBS.test(callText(row))) continue;
    if (isStructuralTailorCall({ kind, action, observation, instruction, target })) continue;
    const amount = tailorAmountOk(row.amount) ? row.amount.trim() : null;
    out.push({
      garment: "",
      kind,
      action,
      amount,
      target: cleanTailorLine(target) ?? "",
      instruction: "",
      fixable: "tailor",
      observation: "",
    });
    if (out.length >= TAILOR_CALLS_MAX) break;
  }
  return out;
}

function previewLine(call: TailorCall): string {
  const label = KIND_LABEL[call.kind];
  const phrase = tailorActionPhrase(call.action);
  const amount = call.amount ? ` ${call.amount}` : "";
  const target = call.target ? ` Target: ${call.target.replace(/\.+$/, "")}.` : "";
  return `${label}: ${phrase}${amount}.${target}`;
}

/** The single-image edit prompt. Built only from kind, action, amount and cleaned target. */
export function tailorPreviewPrompt(calls: TailorCall[]): string {
  const lines = previewableTailorCalls(calls).map(previewLine);
  return [PREVIEW_OPEN, ...lines, PREVIEW_CLOSE].join("\n");
}
