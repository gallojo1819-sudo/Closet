import { useMemo, useRef, useState } from "react";
import {
  TAILOR_CAN_FIX_TITLE,
  TAILOR_COPIED_LABEL,
  TAILOR_COPY_LABEL,
  TAILOR_FITS_TITLE,
  TAILOR_HIDDEN_TITLE,
  TAILOR_NOTHING_TEXT,
  TAILOR_PRINT_LABEL,
  TAILOR_RETAKE_TEXT,
  TAILOR_SHARE_LABEL,
  TAILOR_SIZE_TITLE,
  TAILOR_TICKET_TITLE,
} from "@/lib/tailor-check/copy";
import { TailorPreview, type TailorPreviewCaller, type TailorPreviewGuard } from "@/components/tailor-check/tailor-preview";
import { tailorCallLine, tailorPartLabel, type TailorCall, type TailorReport } from "@/lib/tailor-check/report";
import { tailorTicketText } from "@/lib/tailor-check/ticket";
import { todayISO } from "@/lib/utils";

function CallList({ calls, attr }: { calls: readonly TailorCall[]; attr: string }) {
  return (
    <ul className="mt-2 space-y-2">
      {calls.map((call, index) => (
        <li key={`${call.garment}-${call.action}-${index}`} {...{ [attr]: "" }} className="text-sm leading-relaxed text-ink">
          {tailorCallLine(call)}
          {call.fixable === "size_or_return" && call.observation ? (
            <span className="mt-1 block text-ink-soft">{call.observation}</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function TicketCard({ text }: { text: string }) {
  const preRef = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        return;
      }
    } catch {
      /* fallback selects the text */
    }
    const node = preRef.current;
    if (!node) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  };

  const share = async () => {
    if (!navigator.share) return;
    try {
      await navigator.share({ text });
    } catch {
      /* the person cancelled */
    }
  };

  const print = () => {
    window.print();
  };

  return (
    <section data-tailor-ticket className="space-y-3 border border-hairline bg-paper p-4">
      <h3 className="font-editorial text-xl tracking-tight">{TAILOR_TICKET_TITLE}</h3>
      <pre
        ref={preRef}
        data-tailor-ticket-text
        className="overflow-x-auto whitespace-pre-wrap font-mono text-sm leading-relaxed text-ink"
      >
        {text}
      </pre>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-tailor-copy
          onClick={() => void copy()}
          className="micro min-h-[44px] border border-hairline px-3 text-ink-soft hover:border-hairline-strong hover:text-ink"
        >
          {copied ? TAILOR_COPIED_LABEL : TAILOR_COPY_LABEL}
        </button>
        {canShare ? (
          <button
            type="button"
            data-tailor-share
            onClick={() => void share()}
            className="micro min-h-[44px] border border-hairline px-3 text-ink-soft hover:border-hairline-strong hover:text-ink"
          >
            {TAILOR_SHARE_LABEL}
          </button>
        ) : null}
        <button
          type="button"
          data-tailor-print-btn
          onClick={print}
          className="micro min-h-[44px] border border-hairline px-3 text-ink-soft hover:border-hairline-strong hover:text-ink"
        >
          {TAILOR_PRINT_LABEL}
        </button>
      </div>
      <pre data-tailor-print className="tailor-print-ticket">
        {text}
      </pre>
    </section>
  );
}

/**
 * The tailor calls the sheet paints after a check. The preview is opt-in and never
 * changes the calls or the ticket.
 */
export function TailorCheckResult({
  image,
  report,
  preview,
  guard,
}: {
  image: string;
  report: TailorReport;
  preview?: TailorPreviewCaller;
  guard?: TailorPreviewGuard;
}) {
  const ticket = useMemo(() => tailorTicketText(report, { date: todayISO() }), [report]);
  const better = report.status === "needs_better_photo";
  const ticketReady = report.canFix.length + report.sizeOrReturn.length + report.cannotJudge.length > 0;
  return (
    <div data-tailor-result className="space-y-5">
      <img src={image} alt="" data-tailor-photo className="size-20 shrink-0 border border-hairline bg-paper-deep object-cover" />
      {better ? (
        <div data-tailor-better className="space-y-2">
          <p className="text-sm text-ink">{report.photoNote}</p>
          {report.cannotJudge.length ? (
            <ul className="space-y-1">
              {report.cannotJudge.map((part) => (
                <li key={part} data-tailor-hidden={part} className="text-sm text-ink">
                  {tailorPartLabel(part)}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <>
          {report.status === "nothing_to_alter" ? (
            <p data-tailor-nothing className="text-sm text-ink">
              {TAILOR_NOTHING_TEXT}
            </p>
          ) : null}
          {report.canFix.length ? (
            <section data-tailor-can-fix>
              <h3 className="font-editorial text-xl tracking-tight">{TAILOR_CAN_FIX_TITLE}</h3>
              <CallList calls={report.canFix} attr="data-tailor-fix" />
            </section>
          ) : null}
          <TailorPreview image={image} report={report} preview={preview} guard={guard} />
          {report.sizeOrReturn.length ? (
            <section data-tailor-size>
              <h3 className="font-editorial text-xl tracking-tight">{TAILOR_SIZE_TITLE}</h3>
              <CallList calls={report.sizeOrReturn} attr="data-tailor-size-call" />
            </section>
          ) : null}
          {report.fitsWell.length ? (
            <section data-tailor-fits>
              <h3 className="font-editorial text-xl tracking-tight">{TAILOR_FITS_TITLE}</h3>
              <ul className="mt-2 space-y-1">
                {report.fitsWell.map((line) => (
                  <li key={line} className="text-sm leading-relaxed text-ink">
                    {line}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {report.cannotJudge.length ? (
            <section data-tailor-cannot>
              <h3 className="font-editorial text-xl tracking-tight">{TAILOR_HIDDEN_TITLE}</h3>
              <ul className="mt-2 space-y-1">
                {report.cannotJudge.map((part) => (
                  <li key={part} data-tailor-hidden={part} className="text-sm text-ink">
                    {tailorPartLabel(part)}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-sm text-ink-soft">{TAILOR_RETAKE_TEXT}</p>
            </section>
          ) : null}
          {ticketReady ? <TicketCard text={ticket} /> : null}
        </>
      )}
    </div>
  );
}
