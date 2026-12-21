import { useExperiment, writeExperiment } from "@/lib/experiment";
import { cn } from "@/lib/utils";

/** Optional mix switch. Off by default. Rules still apply. */
export function ExperimentSwitch({ className }: { className?: string }) {
  const on = useExperiment();
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <button
        type="button"
        role="switch"
        data-experiment
        aria-checked={on}
        aria-label="Experiment"
        onClick={() => writeExperiment(!on)}
        className={cn(
          "micro inline-flex min-h-[44px] items-center border px-3 py-2",
          on ? "border-ink bg-ink text-paper" : "border-hairline text-ink-soft hover:border-hairline-strong hover:text-ink",
        )}
      >
        Experiment
      </button>
      {on ? <p className="micro text-ink-soft">Mixes styles more freely. Rules still apply.</p> : null}
    </div>
  );
}
