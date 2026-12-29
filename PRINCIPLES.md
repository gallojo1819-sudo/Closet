# Closet principles

Adopted 2026-12-29. Changes to this file need Joe's go.

1. Every change is explained to Joe in plain words and waits for his go. Why: Joe decides what ships.
2. Never merge anything broken: merge only on Closet Prod Audit's GO for the exact head SHA, with checks green. Why: protects the live app.
3. The builder never approves its own work. Why: independent review catches misses.
4. Never touch or wipe stored closet data (`closet.v6`, `closet_meta`, `closet-images`, `garments_v2`). Why: Joe's clothes and photos must survive every change.
5. No ratings, scores or percentages, and no shopping links, buy buttons, store links or prices in the Closet screens. Why: Closet stays a calm catalog of what you own.
6. No spend without Joe's words: tests and screenshots use mocked services, never paid calls (xAI, FASHN, SerpAPI, RentCast, etc.). Why: keeps costs at zero.
7. Catch problems before work starts and before merge, with automatic checks rather than memory. Why: earlier catches are cheaper.
8. Changes to `.github`/CI, branch rules, closing or deleting PRs or branches, and force-push need Joe's own words. Why: these control what can reach `main`.
