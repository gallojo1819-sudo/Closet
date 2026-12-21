import { useState, type FormEvent } from "react";
import { Overlay } from "@/components/closet/overlay";
import { sendFeedback } from "@/lib/auth/beta-gate";
import { FEEDBACK_MAX } from "@/lib/auth/feedback";
import { cn } from "@/lib/utils";

const PILLS = [
  { id: "bug", label: "Bug" },
  { id: "idea", label: "Idea" },
  { id: "look", label: "Look issue" },
] as const;

type Pill = (typeof PILLS)[number]["id"];

function appCommit(): string | null {
  const commit = import.meta.env?.VITE_ENGINE_COMMIT;
  return typeof commit === "string" && commit ? commit : null;
}

export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState("");
  const [category, setCategory] = useState<Pill | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    void sendFeedback({
      data: {
        text,
        category,
        route: typeof window !== "undefined" ? window.location.pathname : "",
        viewport:
          typeof window !== "undefined"
            ? { w: window.innerWidth, h: window.innerHeight }
            : null,
        ua: typeof navigator !== "undefined" ? navigator.userAgent : "",
        commit: appCommit(),
      },
    })
      .then((result) => {
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setSent(true);
      })
      .catch(() => {
        setError("Could not send that note.");
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <Overlay onClose={onClose}>
      <form onSubmit={onSubmit} className="p-6">
        <p className="micro text-ink-soft">Feedback</p>
        <h2 className="mt-1 font-editorial text-2xl tracking-tight">Send feedback</h2>
        {sent ? (
          <p className="mt-4 text-sm text-ink-soft">Thanks. The note is in.</p>
        ) : (
          <>
            <label className="mt-4 block micro text-ink-soft" htmlFor="closet-feedback">
              Note
            </label>
            <textarea
              id="closet-feedback"
              value={text}
              maxLength={FEEDBACK_MAX}
              onChange={(e) => setText(e.target.value)}
              rows={6}
              className="mt-1 w-full border border-hairline bg-transparent px-3 py-2 text-sm"
            />
            <div className="mt-3 flex flex-wrap gap-2">
              {PILLS.map((pill) => {
                const on = category === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setCategory(on ? null : pill.id)}
                    className={cn(
                      "h-9 border px-3 text-sm",
                      on ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft",
                    )}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
            {error ? <p className="mt-3 micro text-accent">{error}</p> : null}
            <button
              type="submit"
              disabled={busy}
              className="mt-5 h-11 w-full bg-accent text-sm text-paper disabled:opacity-40"
            >
              Send
            </button>
          </>
        )}
        <button type="button" onClick={onClose} className="mt-3 micro text-ink-soft">
          {sent ? "Close" : "Cancel"}
        </button>
      </form>
    </Overlay>
  );
}
