/**
 * Plain Tailor Ticket text. No prices, estimates, scores, links, brands or app jargon.
 */
import type { TailorCall, TailorReport } from "./report.ts";
import { tailorActionPhrase, tailorPartLabel } from "./report.ts";

function cap(line: string): string {
  if (!line) return line;
  return line.charAt(0).toUpperCase() + line.slice(1);
}

function alterLine(call: TailorCall, index: number): string {
  const amount = call.amount ? ` ${call.amount}` : "";
  const head = `${index}. ${cap(call.garment)}: ${tailorActionPhrase(call.action)}${amount}.`;
  const extra: string[] = [];
  if (call.target) extra.push(`   Target: ${call.target}.`);
  if (call.instruction) extra.push(`   Note: ${call.instruction}`);
  return [head, ...extra].join("\n");
}

function sizeLine(call: TailorCall): string {
  const reason = call.observation || call.instruction || call.target || `${tailorActionPhrase(call.action)} on the ${call.garment}`;
  return `- ${cap(reason)}${/[.!?]$/.test(reason) ? "" : "."}`;
}

function hiddenLine(part: TailorReport["cannotJudge"][number]): string {
  return `- ${tailorPartLabel(part)}.`;
}

/** Plain-text ticket. Empty sections are left out. */
export function tailorTicketText(report: TailorReport, opts?: { date?: string }): string {
  const lines: string[] = ["TAILOR TICKET"];
  if (opts?.date) lines.push(opts.date);
  lines.push("");

  if (report.canFix.length) {
    lines.push("Please alter:");
    report.canFix.forEach((call, i) => {
      lines.push(alterLine(call, i + 1));
    });
    lines.push("");
  }

  if (report.sizeOrReturn.length) {
    lines.push("Not for alteration (fit issue, not a tailoring job):");
    for (const call of report.sizeOrReturn) lines.push(sizeLine(call));
    lines.push("");
  }

  if (report.cannotJudge.length) {
    lines.push("Could not judge from the photo:");
    for (const part of report.cannotJudge) lines.push(hiddenLine(part));
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}
