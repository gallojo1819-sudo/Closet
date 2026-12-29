# Closet

Personal wardrobe app (TanStack Start + React 19, Zustand store persisted as `closet.v6`, images in IndexedDB).

## Routes

- `/` Today, `/closet`, `/add`, `/lookbook`, `/pack`, `/buy-check`, `/week` are the pages.
- `/outfits` redirects to `/lookbook` on purpose: the Outfits room was folded into the Lookbook in
  "Five rooms. Tap a look." (1d3ab5b, Sep 12 2026). Keep the redirect; old links still land.
- `/stylist` has no page of its own on purpose: it opens the stylist dock's panel and steps back to
  the page you were on ("The stylist is a small Ask control on every page", cb7e338, Oct 5 2026).
  The chat UI lives in `src/components/shell/stylist-dock.tsx`.

## Working rules

- Read `PRINCIPLES.md`, `GOALS.md` and `docs/PREFLIGHT.md` before starting work.
- Never wipe `closet.v6` or `closet_meta`. No bulk rewrites of stored garments: fix at read/display
  (`src/lib/garment-category.ts`, `garment-color.ts`, `garment-notes.ts`) and stop bad writes at add time.
- A skip never writes a veto. No house or brand names in copy or fixtures.
- Engine outputs are pinned to a snapshot (`src/lib/engine-speed.test.ts`); `canonicalize` in
  `color.ts` and the occasion gates feed it, so change them only with the snapshot in mind.
- Overlays go through a body portal (`Overlay`, `BodyPortal`): the page containers animate with a
  transform (`.rise`), which traps `position: fixed`.
- Tests need Node 22.6+ (`--experimental-strip-types`; Node 20 has no type stripping and no loader
  is bundled, so `npm test` fails there at once): `npm test`, `npm run typecheck`, `npm run lint`.
  `package.json` says so in `engines`.

## Round log

- row-dupe-count (Oct 13 2026): a piece sat twice in one Lookbook row because two garments stored
  under one name ("light grey pleated trousers", material "wool" vs. empty) got different twinKeys
  (the material falls back to a name word). Fix: `twinGroups` in `detectors/ideas.ts` merged groups
  whose members share `slot|normalised name` (only ever groups more); the storedRows fallback in
  `rowWays` now checks twins per row too. (The name merge was replaced by a photo-hash merge in
  twin-by-photo, Oct 13 2026: a shared name is not a shared piece.) The header read "8 looks" because it counted only the
  week row (capped at 8): `screenLookCount` in `lookbook-status.ts` counts the week cards that
  render plus the idea-row cards. `nameWithColor` replaces the whole leading colour phrase.
- header-count (Oct 13 2026): the header's "N looks" and DetectorSections read one list,
  `sectionRows` in `detectors/cells.ts` (both branches, "Your usual" included);
  `renderedSectionLooks` is that list flattened. `lookbook-header-count.test.tsx` renders the
  section to markup over six Re-dress pages per chapter on the 157-piece fixture and checks the
  header against the cards drawn. `detectors.test.ts` pins the component's import line and the
  `{row.title}` heading. vitest resolves `@/` via an alias in `vitest.config.ts`.
- stylist-memory (Oct 13 2026, claude/stylist-memory): the stylist keeps what the user tells it.
  `supabase/migrations/20261013200000_stylist_notes.sql` (hand-applied, not `migrations/`) makes
  `stylist_notes` with RLS; `src/lib/stylist-notes/` holds the module (`notes.ts`: add/listActive/
  delete over a backend, same-topic supersede keeps the older row), the pure classifier
  (`classify.ts`, cue words, no model call), the top-8-by-topic-then-recency ranker and prompt
  block (`rank.ts`), the dock hook (`remember.ts`, runs beside learnFromAsk, never on a Skip), and
  the server loader (`notes.server.ts`, caller token under RLS). `askStylist` appends a REMEMBERED
  block after NOTES. The notes view is `components/shell/stylist-notes.tsx`, toggled in the dock.
  `policy.test.ts` runs the migration verbatim in PGlite with a stubbed auth schema.
- real-fixture (Oct 13 2026, claude/stylist-memory): the test closet is the owner's real pieces
  only. `engine-garments.json` holds all 157 active pieces of the Oct 13 export (the 15 added Oct
  10 included); the 15 hand-drafted `x_*` stand-ins in `redress-extra.json` are gone, and
  `__fixtures__/snapshot.ts` exports one list (`testCloset` = `liveSnapshot`). The refresh
  script takes `--from-file <path>` to reduce an export kept outside the repo with the same
  filter and strip as the Supabase read (no network). `engine-snapshot.json` was re-recorded
  from the 58d7b8c tree on the 157 pieces. Finding: the "out" chapter's week row has 5 cards on
  the real closet (five or six non-sneaker shoe groups pair, and a row never repeats a piece);
  the stand-ins' fake shoes and jackets had hidden that. `redress-fill.test.ts` now asks for a
  full week row only where the scarcest core slot has eight look-alike groups, and
  `redress-rowdupe.test.ts` allows one look in a relaxed plain row, as redress-fill already did.
- mules-fall (Oct 13 2026, claude/stylist-memory): the brown suede mules (casual and dressy) never
  paired on out or weekend in fall because `XC-SEA-3` in `stylist/rules.ts` hard-failed every mule
  in fall and winter (the `summer_fabric_piece` signal names all mules). Now `coldMule` (a mule
  whose name, subtype or material says suede, leather, shearling, wool, felt or velvet) is a fall
  shoe: not a summer piece, soft -5 (the rule JSON's `mule_delta`) on fall weekday/out, hard in
  winter only; summer mules are unchanged. `weekRotationRow` now `settle`s the verdict of core
  pieces the row never tried (scarcest slot first, least-recently-shown first) with the page's
  search budget, which counts tries (PAIR_SEARCHES × PAIR_TRIES) rather than calls, so a piece no
  legal look can hold is in `unpairable` on the first page that can judge it (the mules in winter:
  weekend tap 1), never silent. Out/fall week row: 6 cards (six pairable shoe groups) and no
  one-look row. `redress-fill.test.ts` pins the week row to min(8, the scarcest core slot's
  pairable groups) and counts coverage by the page's merged twin groups; `redress-rowdupe.test.ts`
  allows a one-look row only under ROW_MIN pairable shoe groups and pins the header to the cards.
  Fixture names are the stored names without the maker (`fixtureName` in the refresh script: the
  brand phrase, `HOUSE_WORDS` and logo initials cut, a placeholder falls back to `builtName`), so
  the pattern and colour words are back ("red gingham shirt", "blue pinstripe trousers"); 123 of
  157 names changed and `engine-snapshot.json` was re-recorded from the 58d7b8c tree with the same
  rule patch. `matrix.test.ts` allows a cold-weather mule in fall. Side effect caught by
  `houses-rank.test.ts`: the matrix spreads jackets across every row built in a session, and the
  mule looks in earlier house rows shifted which jacket the weekend/fall matrix gave two looks, so
  the navy colour row fell to 2. `finishStyled` now has `publishColor`: a colour row short of
  `COLOR_ROW_MIN` (3) re-dresses the next matrix looks with a legal in-season jacket that carries
  the colour (colour rows are not among the pinned engine outputs; `publish` is untouched).
  With the names back, two "brown blue plaid shirt" pieces get different twinKeys but one merged
  group (nameKey), so the route handed `advanceRotation` the merged `twinGroups` key (was
  twinKey): otherwise the never-shown name-twin blocked the cycle reset (undone in twin-by-photo,
  below). The rule JSON (`2026-09-30-proposed-stylist-rules.json`) is a law
  file pinned by hash in `profiles.test.ts`, so its XC-SEA-3 #1 case ("fail: mules in fall") is
  overridden in `rules.test.ts` (`SUPERSEDED`), not edited.
- twin-by-photo (Oct 13 2026, claude/stylist-memory): the name merge was wrong. g_z6syv3lx30tn
  (regular collar, warmth 3) and g_21b6d3qcohmu (button-down, warmth 2) are two shirts both stored
  as "brown blue plaid shirt"; merged, the second never led a row (a group ranks by its
  latest-shown member) and never got a card. `twinGroups` now merges twinKey groups only when
  members share a photo (`photoKey`: slot + `fileHash`, the source-file fingerprint rack.ts
  already dedupes on); a name alone never merges. With the shirts apart, every chapter's cycle
  closes on twinKey-level keys, so the route hands the rotation `twinGroups(garments).key`
  (= twinKey on the fixture, which has no hashes) and the tests' `ALIKE`/`KEY` are the same.
  `redress-live.test.ts` pins the shirts as two pieces that each get a card where allowed;
  `redress-rowdupe.test.ts` gives its two trousers one `fileHash` and checks the shirts stay
  apart. In the Oct 13 export no same-name pair shares a hash (one unrelated pair does). Row
  counts unchanged; out's final unpairable count is 74 (was 75). `docs/closet-out-clashes.md`
  derives, by running the engine on the fixture before and after the renames, why out pairs
  under half the closet: the out gate (top must be an oxford, polo, camp collar or knit; no
  sneaker while loafers are owned; no distressed jeans), not the pattern words; XC-PAT-1 hard
  hits are 0.3% of sampled out looks and cost no piece its pairability.
- today-consistency (Oct 14 2026, claude/today-consistency): four live-audit findings. (1) Today
  changed on every load: the open effect's `rerollDrop` ran in memory (never persisted) with
  inputs that moved between loads (`momentOfDay`, the live degrees, the memory-only `thisWeek`
  row, `lookCountMap(looks)`, and an `ownedCount` dep that re-ran on the sample rack and again
  on the real closet). Now `rerollDrop(..., { season })` is the daily pick (`src/lib/daily-pick.ts`):
  salt = FNV of `todayISO()` + the sorted live ids, moment fixed to `DAILY_MOMENT`, weather =
  `weatherForSeason(bucket)` (unmeasured, so jackets go by season), no week keys, no auto-look
  counts; Skip/Reshuffle keep their salts. The bucket is frozen per day under localStorage
  `closet.today-season.v1` (not closet.v6). The effect waits for a settled closet (`hasRealPieces`
  or a local-only sample) and re-runs on `liveIdsKey`, not `ownedCount`. The pick stays in memory
  on purpose: a gate-open `setDrop` stamps `setAt`, which `mergeDrop` lets outrank a Skip made on
  another device. (2) The dock's "This look" was the last persisted stylist message; it is now
  Today's look through one selector, `todayLookPieces` in `src/lib/today-look.ts` (the Today
  page's `shown`, `answerTodayAsk`, the dock), until an ask in this session answers; the thread
  (`components/shell/stylist-thread.tsx`) renders the user's own messages in order;
  `swapBaseIds` takes `todayIds` and `asksAboutToday`. (3) `retitleFakeNames` wrote "Cream knit"
  into stored names on every load (`nameFromPixels` defaulted lead "Cream" and kind "knit"): the
  store action and its app-shell call are gone; `nameFromPixels` names only with a sampled colour
  and a real kind (an "other" stays a "piece", pattern word kept). `pieceLabel` picks a suffix
  unique within the same-name group (colour, material, subtype, fit; never brand), else "· 2".
  The two "New piece" ids had no `garments_v2` row because the mirror ran only after a camera
  tag; the studio now mirrors at add time (`mirrorAdded`); the backfill for the two existing ids
  is written up in `docs/relational-copy-backfill.md`, not run. (5) A piece led several rows:
  `rowWays` keeps a page-wide `leads` set (twin keys of each row's first card, the week row's
  via `leadIds`), and `heroRow` orders lead heroes last and keeps lead partners off a row's first
  card while another hero can dress. Row counts unchanged (6 out/fall, 8 elsewhere). Tests:
  `today-pin`, `stylist-today`, `piece-label`, `lookbook-crossrow` (vitest). Source pins updated
  in `look.test.ts`, `stylist-page.test.ts`, `look-collage.test.ts`, `lookbook.test.ts`,
  `data/copies.test.ts`. `diag/qa-today-pin.mjs` loads the preview twice (CHROME_PATH,
  CLOSET_V6_FILE) and compares the page with the dock.
- today-consistency-fix (Oct 14 2026, claude/today-consistency-fix): the live check of f51a011
  (signed in) still failed on three counts. (1) Dock: the daily pick lived in the Today page's
  effect, so on any other page (or before its weather fetch) the dock read yesterday's drop,
  and "this session" was a module-load timestamp (a kept-alive tab or a future-stamped message
  from another device counted). Now `useDailyPick` (`src/lib/use-daily-pick.ts`, called by
  AppShell) rolls the pick on every page; `todayLookPieces` falls back to the pick itself
  (`dailyPickIds` → `pickDropIds` in `drop-pick.ts`, the pure assembly `rerollDrop` now also
  uses, under the bucket from `today-season.ts`) when no cell holds today's look, so the page,
  the dock and `answerTodayAsk` agree before and after the effect lands. The dock's thread is
  the ids it pushed this session (`stylist-session.ts`: `sessionThread` with the dock's own
  echo, `thisLookMessage` = a stylist answer pushed today), and an ask is bounded:
  `askWithDeadline` (8 s) then `localStylistReply` (composeAtlasLook) so a reply always
  renders; `xaiFetch` has `AbortSignal.timeout` and the notes read a 3 s race. (2) Names:
  `displayName` in `piece-label.ts` sets aside untrusted stored names (placeholders, bare
  category words, filenames, the old renamer's "Cream knit" with no cream tagged) and builds
  one from the fields; `pieceLabel` groups by the shown name and suffixes with a real word
  (colour, material, subtype, fit, pattern), then formality/warmth words, then "added <day>",
  and an ordinal only when every field is the same (on the fixture: one white/blue sneaker
  pair, the two "other" placeholders). `pieceLine`, `plainName`, `nameLook`, `speakPiece`
  and the plate fallbacks read it; nothing writes a name. (3) Lookbook: a piece leads at most
  one card on the whole page, where a card's lead is what it shows first: a week card its top
  (`weekLeadPiece`, the stacked plate's first band), an idea card its jacket else its top
  (`leadPiece` in `look-collage.ts`). `RowOpts.led` (twin keys) is threaded through heroRow,
  spreadJackets, the forgotten row and the stored fallback; `weekRotationRow` returns `leads`
  and the route hands them to `rowWays` as `leadIds`. Week rows unchanged (6 out/fall, 8
  elsewhere); on weekday/fall seven rows across six pages are 1–2 cards shorter than at
  f51a011 because every card there must carry a jacket, 15 jacket groups pair, and
  `wayCanDress` (exhaustive, theme-aware) shows no row could take the one un-led jacket left;
  `lookbook-crossrow.test.ts` pins the f51a011 row sizes (BEFORE) and allows a shorter row only
  under that proof.
- added-time-labels (Oct 14 2026, claude/today-consistency-fix): no label ends in a bare number.
  `pieceLabel` tells same-name pieces alike in every real field apart by when they were added, in
  Eastern time (`ADDED_TIME_ZONE`): the day ("added Sep 12"), the minute when the day is shared
  ("added Sep 12, 5:07 PM"), the second when the minute is, then the id; the "· 2" ordinal and
  `labelIsOrdinal` are gone. The fixture keeps the stored createdAt (`storedCreatedAt` in the
  refresh script; only an unreadable one gets `FALLBACK_CREATED_AT`), so the two white leather
  sneakers (Sep 12, four minutes apart) and the two placeholders (Oct 10, eight minutes apart)
  read their added time in tests as they do live. Real dates feed `daysIdle`, so
  `engine-snapshot.json` was re-recorded from the 58d7b8c tree with the mules-fall rules patch
  (the recipe reproduced the old pin byte for byte first), and `lookbook-variety.test.ts` runs
  on Oct 14 2026: on Oct 9 no piece of a closet begun Sep 12 is 30 days idle, so no forgotten
  row forms and the out screen falls back to two one-look stored rows. `diag/lookbook-leads.ts`
  is removed.
- photo-library (Oct 15 2026, claude/photo-library): the On-me sheet and the hangtag input were
  camera-only on phones (`capture="environment"` hides Photos on iOS and Android). Both now
  mount `PhotoSourceInputs` (`components/ui/photo-source.tsx`): a "Take photo" input
  (`cameraInputProps`) and a "Choose from Photos" input (`libraryPickProps` in `camera.ts`: no
  capture, no multiple, `CAMERA_ACCEPT` so HEIC comes through), with aria-labels
  `TAKE_PHOTO_LABEL`/`CHOOSE_PHOTOS_LABEL`. The sheet's two buttons sit under the
  `refPhotoLabel` caption ("Add photo"/"Replace photo"); the hangtag row is `HangtagSource`
  (`components/add/hangtag-source.tsx`), and `processHangtag` reports `HEIC_ERROR` when a HEIC
  fails to decode. `photo-source.test.tsx` (vitest) renders `RefPhotoDialog` (now exported) and
  `HangtagSource` to markup and checks both inputs' attributes; it also pins that neither
  component file carries `capture=` or `accept="image/*"` any more.
- clean-cutout (Oct 16 2026, claude/clean-cutout): a piece's cut-out shows only that piece. Joe
  saw the olive field jacket's elbow patch inside the "Cream cable-knit sweater" plate
  (g_mqjsmpqgwwvm: cut from a model shot, sweater under the jacket, stamped clean with nothing
  looking; its navy and green came from the jacket and collar). `src/lib/single-garment.ts` is
  the single-garment check: `checkSingleGarment` is the only producer of the branded
  `SingleGarmentCheck` (the asker is an argument: live, `askSingleGarment` in plate-pass.ts
  calls the server fn `judgeSingleGarment` in packshot-search.ts; tests pass a mocked verdict,
  the one mock allowed) and asks "Does this image show exactly one {subtype}, with no part of
  any other garment, body or background?". `plateResultPatch` (plate.ts) now requires the check
  and stamps clean only on yes; no and unclear are busy, reprint, cutoutSrc "" in every branch
  (fresh plate, kept previous, stored key). `matteFromCheck` is the one place the literal is
  written; every path builds its patch through `guardedPlatePatch` in plate-pass.ts (the
  jacket pass, the print queue, the outline box-crop, the add flow's held plate and its listing
  `commit`, and the official cover via `checkCover` + `officialCoverPatch`, which falls through
  to the plate when the shop picture fails). The verdict is stored as `cutoutCheck` on the
  garment (absent = never checked; no display change: `hasCleanCover` does not read it).
  `cutout-guard.test.ts` pins the branches, that `matteQuality: "clean"` appears only in
  plate.ts (seed.ts is demo data, types.ts the type), that nothing casts into the brand, and
  the entry points by source. Detail sheet: "Redo cut-out" for any piece with a cut-out
  (`hasCutout`) opens `OutlineJacket` on the original; a plate that fails the check writes the
  busy patch (paper tile, the bled cover is not kept as clean) and the tool stays open for a
  tighter box; "Find the real photo" stays for branded pieces that already have a cut-out; a
  caption (`cutoutCheckCaption`) says when the cut-out was never checked or showed more. After a
  clean plate from Joe's own action (Redo, Make a plate, Find the real photo pass
  `{ recolor: true }`) `recolorFromPlate` reads the colours off the plate (tagGarment on the
  cut-out, `colorsFromPlateTag`), never off the source photo; the sign-in jacket pass never
  recolours. `scripts/cutout-audit.ts` (read-only, no network, nothing written; the pure part is
  `src/lib/cutout-audit.ts`) counts, on the Oct 14 export outside the repo, the cut-outs that
  never went through the check: all of them, the sweater listed "needs re-check". Live vision
  verdict UNVERIFIED (no network call in this round).
- assistant-r1 (Oct 18 2026, claude/closet-assistant-r1): the core of an in-app assistant, nothing
  user-visible (no server function, no UI, no network; askStylist and the dock untouched).
  `src/lib/assistant/registry.ts`: `defineRegistry` caps a registry at 15 tools, every name
  `closet_`-prefixed, no duplicates; `toModelTools` gives the JSON-schema function list
  (`z.toJSONSchema`); `runTool` never throws (unknown tool or a schema miss is
  `{ ok: false, error }`, any `g_` id in the args that is not in `ctx.pool` is "That piece is not
  in this closet.", a tool whose risk is not "read" is "needs approval"). `tools.ts` holds the 12
  read tools as wrappers over livePool, pieceLabel, resolvePiecesFromText, composeAtlasLook and
  dressThisPiece, isLegal/explain, checkVerdict/checkSwaps, lookOpinion, looksForHero and
  forceLooksForPiece, the season helpers, todayLookPieces, unusedFromLooks and rotationRank,
  rackNotes, listActive and relevantNotes: every list caps at 10 plus `more`, every piece carries
  id and pieceLabel, reasons go through REASON_BY_RULE, "shown" never "worn", the weather tool
  reads `ctx.weatherF` and says "unmeasured" without one. (`lookbook.ts` is imported first there:
  legal.ts and matrix.ts import each other and resolve only in that order.) `loop.ts` is the
  step-capped ReAct loop over an injected model (stopReason answer / repeat = the same call with
  the same args twice in a row / max_steps = 12; the final text is scrubbed with scrubHouseNames
  and must pass acceptStylistReply, else NOT_IN_CLOSET; garmentIds are the LOOK row, bare ids and
  labels the answer names). `system.ts` states the hard rules at the top and again at the bottom,
  among them Joe's oversized-knit rule (the six knits go only under an oversized jacket or coat,
  never a regular-fit one: stated to the model, not enforced anywhere in the engine; the Knitwear
  round owns enforcement), with three example answers from snapshot pieces by id.
  `assistant.test.ts` and the scripted bench (`bench.ts`, `bench.test.ts`) run under vitest
  (`src/lib/assistant/**/*.test.ts` added to the include). The bench follows the plan's
  Closet-bench table row for row (the plan's ask is the prompt, its "pass when" the row's
  `expect`, on top of the checks every scenario gets): rows 1-21, 28 and 29 run scripted on
  testCloset with memoryNotes() and the row's fixed reading (45°F row 1, 38°F row 2, 72°F row
  3, 45°F rows 10-11, 30°F rows 17 and 21, else 58°F); rows 22-27 are skipped as "memory notes
  and approval cards: Round 3" and row 30 as "xAI down / dock fallback needs the server
  function: Round 2" (saving looks, logging wears and skipping are not tools, ever). No row
  is a known engine gap today (row 8, jeans with the navy blazer on weekday, passes since the
  denim-blazer round made ecru and mid-wash jeans a soft -15); a future gap is run and listed
  apart from passed with the reason, and the test fails if a gap closes without the list changing. Row 10 expects the fair isle half-zip allowed
  for out too (any out look offered around it must be legal); row 17 is a January season clash
  on an owned piece (the pink linen shirt, 30°F, date pinned to 2027-01-15) refused with an
  in-season swap. One summary line: `closet-bench scripted: 23/23 passed, 0 known engine gaps, 7
  skipped, snapshot pieces: <LIVE_SNAPSHOT_COUNT>`. The final text collapses newlines, so an
  answer carries one LOOK row; row 13 lists its three ways in prose and the test resolves them
  by label. Findings: a REASON_BY_RULE line that names a generic garment ("A sport coat over a
  chunky knit.") cannot be quoted in a final answer, because acceptStylistReply reads "chunky
  knit" as a piece the closet lacks; the atlas with a locked piece can return a look out of
  season (weekend/fall around the corduroys gives the navy floral camp shirt), so
  `closet_build_look` retries with the out-of-season pieces on the avoid list, then
  dressThisPiece, then the piece's hero looks, and reports `legal: false` honestly when none
  holds. leftOffLine did not fit (it needs a skipped look and its replacement); the rotation is
  an optional `ctx.rotation` the caller may hand in.

- probability-v2 (Oct 19 2026, claude/probability-v2 on a7016b8): the rating system is gone. No
  numeric score ranks or gates a look anywhere; `passesRules(pieces, ctx) → {pass, failed}` in
  `stylist/legal.ts` is the one verdict (isLegal's hard core plus every rule that was a soft
  delta, each a fail with its id; `ruleHits` tags hard/soft; `RELAX_TIERS` is the ladder: colour,
  then texture/formality, then proportion; season, weather, occasion (`OCC-GATE`, the Lookbook
  gate now in `occasion-gate.ts`, so Today obeys it), slots and clashes are never waived; every
  surface that waives reports `relaxed`). The pass-list `PREFERENCE_IDS` (soft hits that pass):
  JKT-COV-1 soft (fall weekend/travel "jacket preferred", "waived above 72F"; Joe 2026-10-19) and
  JKT-LAY-3 soft (ecru or mid-wash clean jeans with a sport coat; Joe 2026-10-18/19: passes at
  half odds). Deleted in rules.ts rather than failed: XC-SEA-3's cold-weather mule in fall and
  XC-TEX-4's tassel-loafer half (Joe 2026-10-15, confirmed 2026-10-19); JKT-LAY-2's soft cases
  pass in `underHit` (fails only chunky/cable, graphic or collegiate). Every chooser draws
  (`src/lib/draw.ts`: `drawSeed` = `todayNY()` (utils.ts, America/New_York) + surface id + sorted
  live ids + a Skip/Reshuffle/Re-dress counter; `pieceWeight` from rotation alone: worn today 0,
  last 14 days 0.1→1, idle gain after, never-worn or 21 days unsuggested ×2, squared;
  `lookWeight` = the product × `JEANS_BLAZER_ODDS` (0.5) when `jeansWithBlazer` (jackets.ts: a
  sport coat over `ecruOrMidJeans`), the one non-rotation multiplier, applied in `pickLookWith`
  as a coin on the found look and in every finished-look draw; Efraimidis–Spirakis keys).
  Surfaces: `today`, `today:skip`, `today:reshuffle`, `today-suggest`, `week-strip`,
  `lookbook:<occasion>:week`, `lookbook:<occasion>:<rowId>`, `stylist:*`, `check:*`, `dress:*`,
  `more-like:*`, `hero:<id>:<occasion>`. `pickLookWith` (style.ts) is hero-first with a per-hero
  ladder: a locked core piece is the only hero (its partner draw covers the rest), the wide pass
  sweeps every unreached hero on the usual budget before the eightfold one, `excludeIds` leaves
  pieces out (composeAtlasLook's `avoid` is that exclusion set, the numbers mean nothing; R1's
  `closet_build_look` retry is unchanged). `pickDropIds`, `dressThisPiece` (now returns
  `relaxed`), the Lookbook rows (`ideas.ts`, per-look ladder in the wide retry, `Way.waived`,
  pairability cache with tier and cost so a page draws the same warm or cold), `cells.ts`
  (eligibility ≥3 looks, order a seeded draw), `moreLikeThis`, `chapterVisible`
  (lookFitsSeason only), `matrix.ts` (no score sorts; a house the backtracking budget left out is
  filled from the committed state), `finishStyled`/`buildReshuffleRow`, `stylist-page`
  (`rankIndex` first rule-passing on screen, `matesFor` drawn), `checkSwaps` and `lookOpinion`
  (strict rule-passing swaps drawn by weight, "Better: …" kept), `leadHouse` (first passing house,
  Polo last; `scorePlates`/`rankBonus` deleted). Rule copy: `stylist/rule-copy.ts` (id →
  sentence; Check, the builder's "Passes the rules." / "Fails: …", Suggest's reason line).
  Taste: `learnFromLock`, `logWear`, `learnFromSave`, `techniqueLine/Weight/Used` and the
  technique text in `atlasText`/`askStylist` are gone; vetoes stay; `taste.techniques[].weight`
  is stored but never read or written (the Lookbook's taste key reads the vetoes only). Today
  Suggest (`today-suggest.ts`, `data-today-suggest`) draws up to three alternates with Use
  (setDrop) and Save (saveLook), else one reason line. Stylist: `stylist-ask.ts`
  (`askStylistCore`: notes read beside the prompt build capped at 1.5 s, one model with the
  budget left, a second only if 2 s remain, closet fallback, `source: "live"|"closet"`,
  per-phase dev log; `ai-budget.ts`: server 6.5 s, client `ASK_DEADLINE_MS` 9 s), the dock marks
  closet answers like the local fallback, three starter chips on first open (`STARTER_CHIPS`;
  "Something different today" and "Dress my least-worn piece" answer locally), "Thinking…" while
  busy; live latency UNVERIFIED (no key). Lookbook header: `pageResolved({week, ways})`
  (lookbook-status.ts) gates the count line, the skeletons and the empty reason. Outfit with
  this: `dressAcrossOccasions` (dress.ts; the asked occasion, then `heroOccasionsFor`, the five
  hero occasions less those whose per-piece rules refuse the piece) behind `outfitWith`; null
  shows `NO_OUTFIT_NOTE` in the detail sheet and under the Lookbook's "Not in a look yet" chips.
  "N looks with this": `looksWithLabel(n)` in the sheet's button (hidden at 0; the count is
  found after the sheet paints), the Closet heading and the Lookbook heading count the cards
  drawn; `looksForHero` fills toward `HERO_LOOKS` from the piece's hero occasions (an occasion
  whose first draw is empty is dropped), never pads. Brown button-up `g_ap5v0s67pg9d` is
  `OUTER_ELIGIBLE` with the overshirt (jackets.ts; it is the jacket when worn over a top).
  Findings on the snapshot: weekday/fall pages are bounded by the jackets (one lead each) and
  out/fall by its shoe groups, so plain rows run short by design (`__fixtures__/page-room.ts`
  proves no card is left); the navy blazer over ecru/mid jeans passes on a weekend, but on a
  weekday or out every such look trips JKT-FORM-1's formality spread (soft at a7016b8, a fail
  now, not on the pass-list), so weekday jeans-and-blazer looks wear the soft sport coats (taupe,
  corduroy) and the navy blazer reaches Today only through the ladder; on the 09-30 plates
  fixture the matrix's ALD, Purple, RRL and Italian Summer summer-weekend cells are thin
  (`THIN` in matrix.test.ts: one or two distinct tops among the passing cores, or two open shoes
  after the other houses' REP-1 caps; `assignTop3` now fills a house its node budget left out
  from the committed state instead of leaving it empty beside a pool of passing cores). Bench: row 15
  ("Better shoes for this?", polo + linen cream trousers + white sneakers on out) flipped: the
  look fails COL-10 and XC-SEA-3 (the trousers are linen, a season rule no swap or tier waives),
  so no one-shoe swap passes and the tool answers "nothing fixes this with one swap"; not added
  to known gaps, reported for Joe. `probability.test.ts` (vitest) is the acceptance file (120-day
  Today runs per chapter and season with simulated wear, determinism, odds incl. the jeans-blazer
  0.5, rules on every surface, the scorer grep, no rating UI, the owner's rules on real ids,
  Outfit with this over every piece, N looks, looksForHero timing: base 228 ms mean / 489 ms max,
  now 60 ms mean / 455 ms max over the 153 dressable pieces, with `HERO_PICK_TRIES` (1500 rule
  checks, pickLook's `maxTries`, the hero surface only) so a piece no look holds cannot freeze
  the sheet; 142 pieces get five looks, the two shearling jackets none (JKT-COV-3 in fall) beside
  nine tops the slots refuse); `stylist-timing.test.ts` pins the server deadline under the
  client's. Two draw fixes found by the acceptance file: a pinned outer never returns a bare
  core (the dresser used to add the locked jacket back unchecked), and `dressThisPiece` returns
  null rather than re-adding a locked piece the draw could not seat. `WIDE_ROW_TRIES` is 32000
  (at 16000 the out/fall week row of Oct 9 2026's seed closed one card short of its six shoe
  groups with the mules still pairable). `engine-snapshot.json` re-recorded from this tree
  (`__fixtures__/record-engine-snapshot.ts`).

- prob-v2-review (Oct 21 2026, claude/probability-v2 on 268b84d): four review findings on the
  probability-v2 commit. (1) `checkVerdict` (outfit-check.ts) tried a finishing jacket only when
  `needsJacketOnly(failed)`, so a core failing JKT-COV-1 beside a fail a jacket cures (COL-10's
  missing dark anchor) never got one and `checkSwaps` returned nothing; now it tries the jacket
  whenever a `JACKET_COVER_IDS` rule failed and the look has no outer and is in season, and the
  finished look must pass `ruleFails` (`finishingJacket`'s `legalCombo` is season plus the rules;
  `pickTrueOuter` checked the rules after it already). `outfit-check.test.ts` pins, on the live
  snapshot, polo g_939onlwfrg9j + cream cotton trousers g_80sz9s08xpw1 + white sneakers
  g_9q0j6ksxlgcv on out/fall/58F: one footwear swap with a jacket whose full look passes
  `passesRules`, and a linen bottom in fall gets no jacket cure (season is never waived). (2)
  `scripts/house-check-out/*.json` (five files) were tracked by mistake; untracked, kept on disk.
  (3) The look builder's slot borders were the verdict (green/red); filled and open slots are
  `border-ink`, the rest `border-hairline`, the swap strip hairline/ink; `probability.test.ts`
  criterion 6 greps `border-(green|red)-` out of components and routes. (4) `underHit`
  (jackets.ts) had let a plain tee or henley pass under a structured sport coat (hard JKT-LAY-2
  at a7016b8): hard again under `sport_coat_structured` (navy blazer, ivory double-breasted),
  still a pass under a soft one (taupe, corduroy); `jackets.test.ts` grades JKT-LAY-2 #1 as the
  document wrote it (the #1 override is gone) and `probability.test.ts` rule 5b pins the four
  coats with the light blue t-shirt and henley. The weekend/fall matrix moved the henley from
  the ivory double-breasted blazer to the taupe one, so `engine-snapshot.json` was re-recorded
  from this tree (`matrixWeekendFall` is the one key that changed); `look-opinion.test.ts` pins
  the neutral edge. Not applied: bench row 15 still builds its look
  on the linen cream trousers (g_0re8nrx2mpdy), so XC-SEA-3 fails on out/fall and no shoe swap
  passes; switching the row to the cotton trousers waits on Joe. Bench: row 15 is the one
  failing row (`closet-bench scripted: 22/23 passed, 0 known engine gaps, 7 skipped`).

- bench-row15-cotton (Oct 21 2026, claude/probability-v2 on the prob-v2-review commit, Joe OK'd
  2026-10-21): `IDS.creamTrousers` in `src/lib/assistant/bench.ts` is now the cream cotton
  trousers g_80sz9s08xpw1 instead of the linen g_0re8nrx2mpdy. Only row 15 (SNEAKER_OUT, "Better
  shoes for this?") uses it; with linen, XC-SEA-3 (resort in fall, never waived) failed the look
  on out/fall so no shoe swap could pass. Coverage stays on the 90-day window. Bench:
  `closet-bench scripted: 23/23 passed, 0 known engine gaps, 7 skipped`.
- beta-login (Dec 21 2026): invite allowlist replaces the Joe-only wrong-account gate.
  `src/lib/auth/beta-access.ts` reads `OWNER_EMAILS` (default `joe@prereal.com`) and
  `BETA_ALLOWED_EMAILS` on the server. `verifyCaller` returns the verified email; `callerGate`
  refuses a denied caller with `BETA_CLOSED` before any quota take. `judgeSingleGarment` is on
  the vision bucket. Beta caps live in `BETA_LIMITS`. Device isolation: `planAccountLink` in
  `device-owner.ts` replaces the local view when `closet.local.owner` / `closet.cloud.last`
  names a different user and the rack has real pieces, so a shared laptop cannot push the
  previous owner's closet. Empty-closet onboarding is `onboarding-card.tsx`. Feedback is
  `sendFeedback`: structured log, optional `FEEDBACK_WEBHOOK_URL`, no table, no rating.
- should-i-buy-this (Dec 22 2026): Snap Check at `/buy-check`. Closet header "Should I buy this?"
  opens it; bottom nav stays 4, top bar stays 5. Photo read uses existing `tagGarment` /
  `classifyScan` (one retry, picker on 2+ boxes, manual fallback). Candidate id prefix
  `buy-check:` lives in memory only. Overlap is slot + kind + colour family; outfits are
  `looksForHero` filtered to `ruleFails` empty, first 3, never padded. Verdict ties to
  `whatsMissingShell`. Check never writes `closet.v6`, `closet_meta`, or closet garment keys.
  "I bought it — add to Closet" stages `idb:pending:buy-check` and Studio's `BoughtPhoto`
  waits for "Add this piece" because `takeCameraShot` saves at once.

- week-planner-pr2 (Dec 23 2026): "Your week" on `/week` below What's on?. `planWeek` in
  `src/lib/week/week-plan.ts` draws each day with `pickDropWith` and rotation (the opposite of
  `/pack`). Device-only `closet.week.v1.<owner>` (`week-store.ts`); `clearOtherWeekPlans` sits
  beside the trip cleanup in `applyReplacement`. Zero AI. `/pack` and the engine unchanged.

- tailor-check-pr1 (Dec 23 2026): Tailor Check critique + plain Tailor Ticket. `TailorCheckButton`
 sits beside Check my fit on empty Today, Today and Lookbook. Free on-device `precheckTailorPhoto`
 runs `checkTryOnPhoto` before any server call. `tailorCheck` shares the `outfit_check` bucket,
 one vision call, `maxTokens` 1400 (`xaiVisionJson` default stays 600). Pure `shapeTailorReport`
 splits tailor vs size/return and forces structural shoulder/lapel/body-length calls to
 size/return. Ticket Copy / Share / Print. No PR 2 preview. No closet.v6 / closet_meta /
 closet-images writes.

- studio-cutout-pr-a (Dec 24 2026): every piece photo sits on `#F4EFE6` (`photo-ground`); collage tiles lost `--tint` and `.collage-piece img` multiply. Stored cut-outs are 1024×1280. `src/lib/segment.worker.ts` runs BritishWerewolf/U-2-Netp via `@huggingface/transformers` from same-origin `/models/u2netp/` (WebGPU then WASM); the ORT glue is handed over as a blob URL because Vite will not import a `/public` module. Flood cutout remains the fallback. `assessCutout` in `cutout-quality.ts` keeps leftover ground from being stamped clean. `paintSeparation` draws a contact shadow on every piece; light pieces keep the hairline. `RENDER_REV` is 3. `piecesNeedingStudio` is the all-category local pass; paid redraw stays off unless opted in, behind owner 200 / beta 40. Clean-up renders store 1024×1280 WebP 0.9 (JPEG 0.92 fallback).

Follow-ups (logged, not fixed): season.ts / outfit-check XC-SEA-3 shows "A summer piece in fall." for a summer piece checked in winter (bench row 16, mules in winter); in winter it should read "A summer piece in winter."
