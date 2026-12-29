# Closet goals

Adopted 2026-12-29. Values are the baseline measured that day.

| Goal | Measure | Baseline (2026-12-29) | Target | How to check |
| --- | --- | --- | --- | --- |
| `main` is always green | typecheck, lint, test, build, build:check all exit 0 on `main` | typecheck, lint, build, build:check pass; `npm test` fails (1 speed test 13.55 ms vs 10 ms; 4 vitest setup timeouts) | all pass | CI run on `main` |
| Every PR is checked automatically before merge | share of merged PRs with GitHub CI (typecheck, lint, test, build) | 0 of last 12 (#41–#52) | 100% | `gh pr list --state merged --json statusCheckRollup` |
| Nothing broken reaches the live site | live checks passed after merge | 7 of 7 (#46–#52) | 100% | Closet Prod Audit live-check summaries |
| Reviews settle quickly | FIX rounds per PR | 5 of 7 GO first time; 2 needed one FIX (#49, #50) | most PRs GO within 1 FIX round | review files |
| Approved work goes live fast | time from GO to live | not measured yet (merge→Production deploy 20–40 s) | set after measuring | log GO time and deploy time per PR |
