import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useAccount } from "@/lib/cloud/account";
import { jacketDraftVersion, subscribeJacketDrafts } from "@/lib/jacket-draft";
import { Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OutfitCheckBar } from "@/components/shell/outfit-check-bar";
import { askStylist, trendLayer } from "@/lib/ai";
import { CHECK_DEADLINE_MS, LOOK_ASK_DEADLINE_MS } from "@/lib/ai-budget";
import { askAboutLook } from "@/lib/ask-about-look";
import { LOOK_ASK_HINT, LOOK_ASK_TIMEOUT_TEXT } from "@/lib/assistant/ask-about-look";
import { checkOutfit } from "@/lib/outfit-check-ask";
import { offerLookSwaps } from "@/lib/look-sheet-swaps";
import { subscribeStylistPanel, takePendingFocus, type FocusRequest } from "@/lib/stylist-panel";
import { prepareOutfitPhoto, submitOutfitCheck } from "@/lib/outfit-check-client";
import { SIGNED_OUT, isGateMessage, limitMessage } from "@/lib/auth/ai-quota";
import { CHECK_LOADING_TEXT, CHECK_USER_TURN } from "@/lib/outfit-check-copy";
import {
  WHICH_PIECE,
  dressThisPiece,
  looksLikePieceAsk,
  occasionFromDressPrompt,
  resolvePiecesFromText,
} from "@/lib/dress";
import { draftFromMessage, recordStylistQuestion, restoreIfAskWrote, stylistLookToSave } from "@/lib/stylist-thread";
import {
  NOT_IN_CLOSET,
  answerAsked,
  answerTodayAsk,
  asksAboutToday,
  briefLine,
  briefOccasion,
  isAdviceAsk,
  isTodayOutfitAsk,
  lookReply,
  looksLikeAtlasBlock,
  readStylistPage,
  rememberedLooks,
  replyFromStylistResult,
  screenSentence,
  stylistAskFields,
  stylistPayload,
  subscribeStylistPage,
  swapBaseIds,
} from "@/lib/stylist-page";
import { nameLook } from "@/lib/look";
import { livePool } from "@/lib/rack";
import { todayLookPieces } from "@/lib/today-look";
import { todaySeasonBucket } from "@/lib/today-season";
import {
  ASK_DEADLINE_MS,
  askWithDeadline,
  differentTodayReply,
  isDifferentTodayAsk,
  isLeastWornAsk,
  leastWornReply,
  localStylistReply,
  markClosetReply,
  sessionThread,
  STARTER_CHIPS,
  thisLookMessage,
} from "@/lib/stylist-session";
import { StylistThread, replyLines } from "./stylist-thread";
import { daysIdle, defaultOccasion, momentOfDay, todayOccasion } from "@/lib/style";
import { useCloset } from "@/lib/store";
import { accountNotes } from "@/lib/stylist-notes/client";
import { rememberFromAsk } from "@/lib/stylist-notes/remember";
import { StylistNotes } from "./stylist-notes";
import {
  acceptTrend,
  composeAtlasLook,
  emptyTaste,
  learnFromAsk,
  pieceVetoIds,
  swapDraft,
  swapSlot,
  trendDue,
} from "@/lib/taste";
import { isStoredOccasion, isStyleFamily, occasionLabel, type Garment, type Occasion, type StyleFamily, type StylistMessage } from "@/lib/types";
import { cn, todayISO, todayNY } from "@/lib/utils";

let trendPassStarted = false;
/* This session's thread is what this dock pushed since the app opened, by id (stylist-session.ts):
   "This look" is Today's look until an ask in this session answers today with another; an
   earlier session's last answer, whatever its timestamp, is not this look. */
const SESSION_IDS = new Set<string>();


function pageOccasion(value: string | undefined, fallback: Occasion | StyleFamily): Occasion | StyleFamily {
  /* A family chip is the chapter. mapOccasion would turn it into weekday. */
  if (isStyleFamily(value) || isStoredOccasion(value)) return value;
  return fallback;
}

/** The slot as he says it, for the line when no swap exists. */
const SWAP_WORD: Record<"top" | "bottom" | "footwear" | "outerwear", string> = {
  footwear: "shoes",
  top: "top",
  bottom: "trousers",
  outerwear: "jacket",
};

/** One small agent on every page. The Stylist chip opens the card. */
export function StylistDock() {
  const hydrated = useCloset((s) => s.hydrated);
  const garmentsAll = useCloset((s) => s.garments);
  const drop = useCloset((s) => s.drop);
  const journal = useCloset((s) => s.journal);
  const thisWeek = useCloset((s) => s.thisWeek);
  const garments = useMemo(() => livePool(garmentsAll), [garmentsAll]);
  const owned = garments;
  const forStylist = garments;
  const messages = useCloset((s) => s.messages);
  const tasteNow = useCloset((s) => s.taste);
  const pushStore = useCloset((s) => s.pushMessage);
  /* The dock's own copy of what it pushed this session: the thread renders it even if the store's
     list is replaced under it (a rehydrate, a merge). */
  const [echo, setEcho] = useState<StylistMessage[]>([]);
  const pushMessage = (m: Omit<StylistMessage, "id" | "createdAt">): string => {
    const id = pushStore(m);
    SESSION_IDS.add(id);
    const stored = useCloset.getState().messages.find((x) => x.id === id);
    setEcho((list) => [...list, stored ?? { ...m, id, createdAt: new Date().toISOString() }]);
    return id;
  };
  const stampMessage = useCloset((s) => s.stampMessage);
  const saveLook = useCloset((s) => s.saveLook);
  const setDrop = useCloset((s) => s.setDrop);
  const setTaste = useCloset((s) => s.setTaste);
  const looks = useCloset((s) => s.looks);
  const page = useSyncExternalStore(subscribeStylistPage, readStylistPage, readStylistPage);
  const sentence = useMemo(
    () => screenSentence(page, owned, rememberedLooks(page)),
    [page, owned],
  );
  /* Until an ask in this session answers today with a look, "This look" is Today's look: the
     same pieces the Today page shows (today-look.ts: the drop dated today, else the daily pick
     under today's frozen bucket), read the instant the panel opens, on every page. */
  const todaySeason = todaySeasonBucket(drop?.weather?.f);
  const draftVersion = useSyncExternalStore(subscribeJacketDrafts, jacketDraftVersion, () => 0);
  const todayPieces = useMemo(() => {
    void draftVersion;
    return todayLookPieces({ drop, journal, thisWeek, garments: owned, taste: tasteNow ?? undefined, season: todaySeason });
  }, [drop, journal, thisWeek, owned, tasteNow, todaySeason, draftVersion]);
  const todayLine = todayPieces.length >= 2 ? lookReply(todayPieces) : null;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  /* The photo for a user turn. Component state only: it is not a field on the message, so closet.v6 never stores it. */
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [mockKind, setMockKind] = useState<string | null>(null);
  /* The account closetCaller already sends. Wait out pending so a reload does not
     flash SIGNED_OUT or consume the auto-ask nonce. Better Auth is not this gate. */
  const account = useAccount();
  const liveAuth = account.pending ? "pending" : account.user ? "in" : "out";
  const checkAuth = mockKind === "signedout" ? "out" : liveAuth;
  const checkAuthRef = useRef(checkAuth);
  checkAuthRef.current = checkAuth;
  /* "Something different today": each ask draws again, a turn further along the Skip surface. */
  const differentTurn = useRef(0);
  const explicitWrite = useRef(false);
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<FocusRequest | null>(null);
  const [hintChip, setHintChip] = useState<string | null>(null);
  const [mockFocusLabel, setMockFocusLabel] = useState<string | null>(null);
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const triedNonce = useRef(0);
  const [shown, setShown] = useState(false);
  const [ring, setRing] = useState(false);
  const [unread, setUnread] = useState(false);
  /* The notes view sits inside the one panel. Closing the panel brings the chat back. */
  const [notesOpen, setNotesOpen] = useState(false);
  const seenRef = useRef(messages.length);

  useEffect(() => {
    return subscribeStylistPanel(() => {
      const req = takePendingFocus();
      if (req) setFocus(req);
      setOpen(true);
    });
  }, []);

  useEffect(() => {
    if (open) return;
    setFocus(null);
    setHintChip(null);
  }, [open]);

  useEffect(() => {
    if (!import.meta.env.DEV || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const lookAsk = params.get("lookAsk");
    if (lookAsk === "dock" || lookAsk === "asking" || lookAsk === "answered") {
      setOpen(true);
      setFocus({
        nonce: 0,
        lookIds: ["g_oxford", "g_trousers", "g_loafers"],
        occasion: "weekend",
        hint: LOOK_ASK_HINT,
      });
      setMockFocusLabel("Navy oxford · Grey trousers");
      if (lookAsk === "dock" || lookAsk === "asking") setBusy(true);
      if (lookAsk === "answered") {
        const createdAt = `${todayNY()}T16:00:00.000Z`;
        const user = { id: "look-ask-user", role: "user" as const, text: LOOK_ASK_HINT, createdAt };
        const reply = {
          id: "look-ask-reply",
          role: "stylist" as const,
          text: "Almost.\nTuck the flannel under the vest, or swap it to the navy sweater.\nLeave the brown boots.",
          createdAt,
        };
        SESSION_IDS.add(user.id);
        SESSION_IDS.add(reply.id);
        setEcho([user, reply]);
      }
    }
    const value = params.get("outfitCheck");
    if (value !== "open" && value !== "picker" && value !== "loading" && value !== "verdict" && value !== "cap" && value !== "signedout") return;
    setOpen(true);
    setMockKind(value);
    if (value === "picker") setPickerOpen(true);
    if (value === "loading") setChecking(true);
    if (value === "loading" || value === "verdict") {
      setThumbs({
        "mock-user":
          "data:image/svg+xml," +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="96"><rect fill="#e6e0d4" width="80" height="96"/><rect fill="#31456b" x="22" y="16" width="36" height="28"/><rect fill="#6d3b3b" x="26" y="46" width="28" height="28"/><rect fill="#5c4033" x="24" y="76" width="12" height="12"/><rect fill="#5c4033" x="44" y="76" width="12" height="12"/></svg>',
          ),
      });
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setShown(false);
    setNotesOpen(false);
    const raf = requestAnimationFrame(() => setShown(true));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!busy) return;
    setRing(true);
    const t = window.setTimeout(() => setRing(false), 1200);
    return () => window.clearTimeout(t);
  }, [busy]);

  useEffect(() => {
    if (open) {
      seenRef.current = messages.length;
      setUnread(false);
      return;
    }
    if (messages.length > seenRef.current) setUnread(true);
  }, [messages, open]);

  useEffect(() => {
    if (!hydrated || trendPassStarted) return;
    const taste = useCloset.getState().taste ?? emptyTaste();
    if (!trendDue(taste, Date.now())) return;
    trendPassStarted = true;
    void trendLayer({ data: {} })
      .then((res) => {
        if (!res.ok) return;
        const state = useCloset.getState();
        const next = acceptTrend(state.taste ?? emptyTaste(), res.sentence, livePool(state.garments), Date.now());
        if (!next) return;
        setTaste(next);
      })
      .catch(() => {});
  }, [hydrated, setTaste]);

  const focusPieces = useMemo(() => {
    if (!focus) return [];
    return focus.lookIds.map((id) => owned.find((g) => g.id === id)).filter((g): g is Garment => Boolean(g));
  }, [focus, owned]);
  const focusLine = focusPieces.length >= 2 ? nameLook(focusPieces) : mockFocusLabel;

  const askFocused = async (prompt: string, mode: "auto" | "typed") => {
    const locked = focusRef.current;
    const q = prompt.trim();
    if (!q || !locked || locked.lookIds.length < 2 || busy) return;
    if (checkAuthRef.current === "pending") return;
    if (checkAuthRef.current !== "in") {
      setHintChip(q);
      if (mode === "typed") pushMessage({ role: "user", text: q });
      pushMessage({ role: "stylist", text: SIGNED_OUT });
      return;
    }
    setBusy(true);
    setText("");
    try {
      const here = readStylistPage();
      const res = await askWithDeadline(
        askAboutLook({
          data: {
            prompt: q,
            lookIds: locked.lookIds,
            garments: forStylist,
            page: here,
            taste: tasteNow ?? emptyTaste(),
            occasion: locked.occasion ?? pageOccasion(here.occasion, todayOccasion(drop)),
            ...(typeof here.weatherF === "number" ? { weatherF: here.weatherF } : {}),
          },
        }),
        LOOK_ASK_DEADLINE_MS,
      );
      if (!res) {
        if (mode === "auto") setHintChip(q);
        else pushMessage({ role: "user", text: q });
        pushMessage({ role: "stylist", text: LOOK_ASK_TIMEOUT_TEXT });
        return;
      }
      if (!res.ok) {
        if (mode === "auto" && (isGateMessage(res.error) || res.reason === "quota" || res.reason === "signed_out")) {
          setHintChip(q);
          pushMessage({ role: "stylist", text: res.error });
          return;
        }
        if (mode === "typed") pushMessage({ role: "user", text: q });
        pushMessage({ role: "stylist", text: res.error });
        return;
      }
      setHintChip(null);
      pushMessage({ role: "user", text: q });
      const pieces = locked.lookIds.map((id) => owned.find((g) => g.id === id)).filter((g): g is Garment => Boolean(g));
      pushMessage({
        role: "stylist",
        text: res.text,
        ...(pieces.length >= 2
          ? {
              garmentIds: pieces.map((g) => g.id),
              draftName: nameLook(pieces),
              draftOccasion: locked.occasion ?? pageOccasion(here.occasion, res.occasion),
            }
          : {}),
      });
      if (res.swaps.length) offerLookSwaps(res.swaps);
    } finally {
      setBusy(false);
    }
  };
  const askFocusedRef = useRef(askFocused);
  askFocusedRef.current = askFocused;

  useEffect(() => {
    if (!open || !focus) return;
    if (focus.nonce === 0 || triedNonce.current === focus.nonce) return;
    if (checkAuth === "pending") return;
    triedNonce.current = focus.nonce;
    void askFocusedRef.current(focus.hint, "auto");
  }, [open, focus, checkAuth]);

  const send = async (prompt: string) => {
    const q = prompt.trim();
    if (!q || busy) return;
    if (focusRef.current && focusRef.current.lookIds.length >= 2) {
      await askFocused(q, "typed");
      return;
    }
    if (owned.length === 0) return;
    explicitWrite.current = false;
    const before = useCloset.getState();
    const staged = recordStylistQuestion(before, q);
    const snap = { looks: before.looks, drop: before.drop };
    pushMessage({ role: "user", text: q });
    setText("");
    setBusy(true);
    try {
    /* The last look answered in this session; an earlier session's answer is not "this look". */
    const previous = [...sessionThread(before.messages, SESSION_IDS, echo)]
      .reverse()
      .find((m) => m.role === "stylist" && m.garmentIds?.length);
    const todayIds = todayPieces.map((g) => g.id);
    const taste = learnFromAsk(before.taste ?? emptyTaste(), {
      text: q,
      garments: owned,
      previousIds: previous?.garmentIds ?? [],
      now: Date.now(),
    });
    setTaste(taste);
    /* A stated never or lean, or a correction of the last look, stays on his account. Not a Skip, not the store. */
    void rememberFromAsk(accountNotes(), {
      text: q,
      garments: owned,
      previousIds: previous?.garmentIds ?? [],
      now: Date.now(),
    }).catch(() => {});
    const vetoed = pieceVetoIds(taste);
    const here = readStylistPage();
    /* "What should I wear today?" is today's look, on every page, before the page answers. */
    if (isTodayOutfitAsk(q)) {
      const today = answerTodayAsk({
        drop,
        journal,
        thisWeek,
        garments: owned,
        season: todaySeason,
        taste,
        ...(typeof here.weatherF === "number" ? { weatherF: here.weatherF } : {}),
      });
      const pieces = today.garmentIds
        .map((id) => owned.find((g) => g.id === id))
        .filter((g): g is Garment => Boolean(g));
      pushMessage({
        role: "stylist",
        text: today.text,
        ...(pieces.length
          ? { garmentIds: pieces.map((g) => g.id), draftName: nameLook(pieces), draftOccasion: today.occasion }
          : {}),
      });
      return;
    }
    /* The starter chips' other two asks answer from the closet: another draw for today, and the piece idle longest, dressed. */
    const pushLocal = (reply: { text: string; garmentIds: string[]; occasion: Occasion | StyleFamily } | null, none: string) => {
      if (!reply) {
        pushMessage({ role: "stylist", text: none });
        return;
      }
      const pieces = reply.garmentIds.map((id) => owned.find((g) => g.id === id)).filter((g): g is Garment => Boolean(g));
      pushMessage({
        role: "stylist",
        text: reply.text,
        ...(pieces.length >= 2 ? { garmentIds: pieces.map((g) => g.id), draftName: nameLook(pieces), draftOccasion: reply.occasion } : {}),
      });
    };
    if (isDifferentTodayAsk(q)) {
      differentTurn.current += 1;
      const occasion = todayOccasion(drop);
      pushLocal(
        differentTodayReply({ garments: owned, journal, drop, taste }, { occasion, previousIds: todayIds, turn: differentTurn.current }),
        "No other look passes the rules today.",
      );
      return;
    }
    if (isLeastWornAsk(q)) {
      pushLocal(leastWornReply({ garments: owned, occasion: todayOccasion(drop), journal, taste }), "Nothing in your closet is waiting to be worn.");
      return;
    }
    /* A swap edits Today's look when the ask says "today" or "this look"; else this session's
       last stylist look, else the look on this page, else Today's. */
    const slot = swapSlot(q);
    const base = slot
      ? swapBaseIds({
          previousIds: previous?.garmentIds,
          page: here,
          looks: rememberedLooks(here),
          drop,
          todayIds,
          aboutToday: asksAboutToday(q),
          garments: owned,
        })
      : [];
    if (slot && base.length) {
      const occasion = pageOccasion(
        here.occasion,
        (previous?.draftOccasion ?? todayOccasion(drop)) as Occasion,
      );
      const edited = swapDraft({
        ids: base,
        slot,
        garments: owned,
        taste,
        occasion,
        ...(typeof here.weatherF === "number" ? { weatherF: here.weatherF } : {}),
      });
      if (!edited) {
        /* Nothing else fits the slot. Say so; never re-send the same look as if it moved. */
        pushMessage({
          role: "stylist",
          text: `No other ${SWAP_WORD[slot]} in your closet works with this look.`,
        });
        return;
      }
      const garmentIds = edited.garmentIds;
      const pieces = garmentIds
        .map((id) => owned.find((g) => g.id === id))
        .filter((g): g is Garment => Boolean(g));
      /* One sentence for the look, never the raw block. */
      pushMessage({
        role: "stylist",
        text: lookReply(pieces) ?? WHICH_PIECE,
        garmentIds,
        draftName: nameLook(pieces),
        draftOccasion: occasion,
      });
      return;
    }
    const local = answerAsked({
      prompt: q,
      page: here,
      garments: owned,
      looks: rememberedLooks(here),
    });
    if (local.kind === "reject") {
      pushMessage({ role: "stylist", text: NOT_IN_CLOSET });
      return;
    }
    if (local.kind === "answer") {
      const pieces = local.garmentIds
        .map((id) => owned.find((g) => g.id === id))
        .filter((g): g is Garment => Boolean(g));
      const occasion = pageOccasion(here.occasion, (previous?.draftOccasion ?? defaultOccasion()) as Occasion);
      pushMessage({
        role: "stylist",
        text: local.text,
        ...(pieces.length
          ? {
              garmentIds: pieces.map((g) => g.id),
              draftName: nameLook(pieces),
              draftOccasion: occasion,
            }
          : {}),
      });
      return;
    }
    const brief = briefOccasion(q);
    if (brief) {
      const rolled = composeAtlasLook({
        garments: [...owned],
        prompt: q,
        occasion: brief,
        taste,
        ...(typeof here.weatherF === "number" ? { weatherF: here.weatherF } : {}),
        ...(here.conditions
          ? {
              conditions: here.conditions,
              ...(here.season === "spring" || here.season === "summer" || here.season === "fall" || here.season === "winter"
                ? { season: here.season }
                : {}),
            }
          : {}),
      });
      const pieces = rolled.garmentIds
        .map((id) => owned.find((g) => g.id === id))
        .filter((g): g is Garment => Boolean(g));
      const line = briefLine(q, pieces);
      if (!line) {
        /* No full look for the brief. The piece-ask line is not the answer here. */
        const label = occasionLabel(brief).toLowerCase() || brief;
        pushMessage({
          role: "stylist",
          text: `Nothing in your closet makes a full ${label} look right now.`,
        });
        return;
      }
      pushMessage({
        role: "stylist",
        text: line,
        garmentIds: rolled.garmentIds,
        draftName: nameLook(pieces),
        draftOccasion: brief,
      });
      return;
    }
    const askText = q.replace(/(?:\bnot the\b|\bdon't use\b|\bdo not use\b|\bdont use\b|\bwithout the\b|\bno\b)\s+[^.,\n]+/gi, " ");
    /* A care or how question is not a dressing ask: nothing is locked, the server answers it. */
    const advice = isAdviceAsk(q);
    const named = advice ? [] : resolvePiecesFromText(askText, owned).filter((g) => !vetoed.has(g.id));
    if (!advice && named.length === 0 && looksLikePieceAsk(q) && !vetoed.size && !slot) {
      pushMessage({ role: "stylist", text: "Tap the piece on Closet." });
      return;
    }
    if (named.length > 0) {
      const occasion = occasionFromDressPrompt(
        q,
        pageOccasion(here.occasion, todayOccasion(drop)),
      );
      const pool = owned.filter((g) => !vetoed.has(g.id) || named.some((n) => n.id === g.id));
      const dressed = dressThisPiece({
        lockedIds: named.map((g) => g.id),
        garments: pool,
        looks,
        occasion,
        weather: typeof here.weatherF === "number" ? drop?.weather : undefined,
        journal,
      });
      if (dressed) {
        const pieces = dressed.pieces.filter((g) => !vetoed.has(g.id) || named.some((n) => n.id === g.id));
        /* One sentence for the look, never the raw block. The pieces are owned. */
        pushMessage({
          role: "stylist",
          text: lookReply(pieces) ?? WHICH_PIECE,
          garmentIds: pieces.map((g) => g.id),
          draftName: nameLook(pieces),
          draftOccasion: dressed.occasion,
        });
      } else {
        pushMessage({ role: "stylist", text: WHICH_PIECE });
      }
      return;
    }
    const sitting = forStylist
      .filter((g) => daysIdle(g) >= 21)
      .sort((a, b) => daysIdle(b) - daysIdle(a))
      .slice(0, 6)
      .map((g) => `${g.name} (${daysIdle(g)}d)`)
      .join(", ");
    const wornLately = journal
      .filter((j) => j.verdict === "worn")
      .slice(0, 5)
      .map((j) => j.garmentIds.map((id) => forStylist.find((g) => g.id === id)?.name).filter(Boolean).join(" + "))
      .filter(Boolean)
      .join("; ");
    const skippedLately = journal
      .filter((j) => j.verdict === "skipped")
      .slice(0, 3)
      .map((j) => j.garmentIds.map((id) => forStylist.find((g) => g.id === id)?.name).filter(Boolean).join(" + "))
      .filter(Boolean)
      .join("; ");
    const context = [
      typeof here.weatherF === "number" ? `NYC ${here.weatherF}°` : "NYC",
      here.occasion ?? "",
      here.season ?? "",
      here.route === "today" ? (drop?.moment ?? "") : "",
      sitting ? `Sitting idle: ${sitting}` : "",
      wornLately ? `Recently worn: ${wornLately}` : "",
      skippedLately ? `He skipped: ${skippedLately}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const thread = before.messages.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    /* The server has ASK_DEADLINE_MS. Past it, or on an error, the closet answers for itself
       (stylist-session.ts), so the panel always shows a reply. */
    const res = await askWithDeadline(
      askStylist({
        data: stylistAskFields({
          prompt: q,
          context,
          garments: forStylist,
          taste,
          lockedIds: named.map((g) => g.id),
          thread,
          page: here,
        }),
      }),
      ASK_DEADLINE_MS,
    );
    if (res === null) {
      const local = localStylistReply({
        prompt: q,
        garments: owned,
        occasion: pageOccasion(here.occasion, todayOccasion(drop)),
        taste,
        ...(typeof here.weatherF === "number" ? { weatherF: here.weatherF } : {}),
        ...(here.conditions
          ? {
              conditions: here.conditions,
              ...(here.season === "spring" || here.season === "summer" || here.season === "fall" || here.season === "winter"
                ? { season: here.season }
                : {}),
            }
          : {}),
      });
      if (!local) {
        pushMessage({ role: "stylist", text: "Couldn't reach the stylist, and nothing in your closet makes a full look. Try again." });
        return;
      }
      const pieces = local.garmentIds
        .map((id) => owned.find((g) => g.id === id))
        .filter((g): g is Garment => Boolean(g));
      pushMessage({
        role: "stylist",
        text: local.text,
        garmentIds: local.garmentIds,
        draftName: nameLook(pieces),
        draftOccasion: local.occasion,
      });
      return;
    }
    const payload = await stylistPayload(res);
    const painted = replyFromStylistResult(payload, owned);
    const pieces = painted.garmentIds
      .map((id) => owned.find((g) => g.id === id))
      .filter((g): g is Garment => Boolean(g));
    /* Real prose stays as written. A raw block with resolvable pieces becomes one sentence. A
       server answer composed from the closet (source "closet") is marked as the local fallback is. */
    const sentence = pieces.length && looksLikeAtlasBlock(painted.text) ? lookReply(pieces) : null;
    const spoken = sentence ?? painted.text;
    pushMessage({
      role: "stylist",
      text: payload.ok && payload.source === "closet" ? markClosetReply(spoken) : spoken,
      ...(pieces.length
        ? {
            garmentIds: pieces.map((g) => g.id),
            draftName: nameLook(pieces),
            draftOccasion: pageOccasion(here.occasion, (payload.occasion ?? defaultOccasion()) as Occasion),
          }
        : {}),
    });
    } catch {
      pushMessage({ role: "stylist", text: "Couldn't answer. Try again." });
    } finally {
      const undo = restoreIfAskWrote(staged, snap, useCloset.getState(), explicitWrite.current);
      if (undo) useCloset.setState(undo);
      setBusy(false);
    }
  };

  const wearDraft = (messageId: string) => {
    const message = messages.find((m) => m.id === messageId);
    const draft = message ? draftFromMessage(message) : null;
    if (!draft) return;
    explicitWrite.current = true;
    /* Wear sets the drop. It writes nothing to taste. */
    setDrop({
      date: todayISO(),
      garmentIds: draft.garmentIds,
      worn: false,
      verdict: "pending",
      weather: drop?.weather,
      occasion: draft.occasion,
      moment: drop?.moment ?? momentOfDay(),
    });
  };

  const saveDraft = (messageId: string) => {
    const message = messages.find((m) => m.id === messageId);
    const draft = message ? draftFromMessage(message) : null;
    if (!draft || message?.lookId) return;
    explicitWrite.current = true;
    /* Save is the one write. It writes nothing to taste. */
    const id = saveLook(stylistLookToSave(draft));
    stampMessage(messageId, { lookId: id });
  };

  useEffect(() => {
    if (checkAuth === "in") return;
    setPickerOpen(false);
    setPhotoNotice(null);
  }, [checkAuth]);

  const checkPhoto = async (file: File) => {
    if (checkAuthRef.current !== "in") {
      setPickerOpen(false);
      return;
    }
    if (busy) return;
    const prepared = await prepareOutfitPhoto(file);
    if (!prepared.ok) {
      setPhotoNotice(prepared.error);
      setPickerOpen(false);
      return;
    }
    if (checkAuthRef.current !== "in") {
      setPickerOpen(false);
      setPhotoNotice(null);
      return;
    }
    setPhotoNotice(null);
    setPickerOpen(false);
    const userId = pushMessage({ role: "user", text: CHECK_USER_TURN });
    setThumbs((prev) => ({ ...prev, [userId]: prepared.image }));
    setChecking(true);
    setBusy(true);
    try {
      const here = readStylistPage();
      const res = await submitOutfitCheck(
        {
          image: prepared.image,
          garments: forStylist,
          page: here,
          taste: tasteNow ?? emptyTaste(),
          ...(typeof here.weatherF === "number" ? { weatherF: here.weatherF } : {}),
        },
        { check: (data) => checkOutfit({ data }), deadlineMs: CHECK_DEADLINE_MS },
      );
      if (!res.ok) {
        pushMessage({ role: "stylist", text: res.error });
        return;
      }
      const pieces = res.garmentIds
        .map((id) => owned.find((g) => g.id === id))
        .filter((g): g is Garment => Boolean(g));
      pushMessage({
        role: "stylist",
        text: res.text,
        ...(pieces.length >= 2
          ? {
              garmentIds: pieces.map((g) => g.id),
              draftName: nameLook(pieces),
              draftOccasion: pageOccasion(here.occasion, res.occasion),
            }
          : {}),
      });
    } finally {
      setBusy(false);
      setChecking(false);
    }
  };

  const form = (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void send(text);
      }}
    >
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Saturday, nothing planned"
        disabled={owned.length === 0}
        className="h-11 min-w-0 flex-1 border border-hairline bg-paper px-3 text-sm text-ink placeholder:text-ink-soft disabled:opacity-40"
      />
      <OutfitCheckBar
        auth={checkAuth}
        pickerOpen={pickerOpen && checkAuth === "in"}
        busy={busy}
        notice={photoNotice}
        onToggle={() => {
          if (checkAuthRef.current !== "in") return;
          setPickerOpen((openNow) => !openNow);
        }}
        onFile={(file) => {
          if (checkAuthRef.current !== "in") return;
          void checkPhoto(file);
        }}
      />
      <Button variant="primary" type="submit" disabled={busy || owned.length === 0}>
        Send
      </Button>
    </form>
  );

  const liveThread = sessionThread(messages, SESSION_IDS, echo);
  const thread = (() => {
    if (!import.meta.env.DEV || !mockKind || mockKind === "open" || mockKind === "picker") return liveThread;
    const createdAt = `${todayNY()}T16:00:00.000Z`;
    const user = { id: "mock-user", role: "user" as const, text: CHECK_USER_TURN, createdAt };
    if (mockKind === "cap") return [{ id: "mock-reply", role: "stylist" as const, text: limitMessage(86400), createdAt }];
    if (mockKind === "signedout") return [{ id: "mock-reply", role: "stylist" as const, text: SIGNED_OUT, createdAt }];
    if (mockKind === "verdict") {
      return [
        user,
        {
          id: "mock-reply",
          role: "stylist" as const,
          text: "Almost.\nTuck the flannel, or swap it to the navy sweater.\nBrown boots over the white sneakers.",
          createdAt,
        },
      ];
    }
    return [user];
  })();
  /* "This look": this session's last stylist answer when it was pushed today; else Today's look. */
  const lastStylist = thisLookMessage(thread);
  const error = lastStylist?.text === NOT_IN_CLOSET ? lastStylist.text : null;
  const look = lastStylist && !error ? lastStylist : null;

  return (
    <>
      {open ? (
        <>
          <button
            type="button"
            aria-label="Close the stylist"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div
            data-stylist-dock
            className={cn(
              "fixed right-4 bottom-[calc(3.5rem+0.75rem+2.75rem+0.5rem+env(safe-area-inset-bottom))] flex max-h-[70dvh] w-[min(100vw-2rem,22rem)] flex-col overflow-auto border border-hairline bg-paper text-ink md:right-6 md:bottom-[4.75rem]",
              focus ? "z-[70]" : "z-50",
            )}
            style={{
              opacity: shown ? 1 : 0,
              transform: shown ? "translateY(0)" : "translateY(8px)",
              transition: "opacity 160ms ease-out, transform 160ms ease-out",
            }}
          >
            <div className="px-4 pt-3">
              <div className="flex items-center justify-between">
                <p className="micro text-ink-soft">This page</p>
                <button
                  type="button"
                  data-stylist-notes-toggle
                  aria-expanded={notesOpen}
                  onClick={() => setNotesOpen((v) => !v)}
                  className="micro text-ink-soft hover:text-ink underline-offset-2 hover:underline"
                >
                  {notesOpen ? "Stylist" : "Notes"}
                </button>
              </div>
              <p data-stylist-screen className="mt-1 text-sm text-ink">
                {sentence}
              </p>
              {focus && focusLine ? (
                <p data-focus-look className="mt-2 inline-flex min-h-[44px] items-center border border-hairline px-2 text-sm text-ink">
                  This look: {focusLine}
                </p>
              ) : null}
            </div>
            {notesOpen ? (
              <div className="mt-3 border-t border-hairline">
                <StylistNotes onBack={() => setNotesOpen(false)} />
              </div>
            ) : (
            <>
            <div className="mt-3 border-t border-hairline px-4 pt-3">
              <p className="micro text-ink-soft">This look</p>
              {!look && todayLine ? (
                <div
                  data-stylist-today
                  data-garment-ids={todayPieces.map((g) => g.id).join(",")}
                  className="mt-1 space-y-1"
                >
                  <p className="text-sm leading-relaxed text-ink">{todayLine}</p>
                  <p className="micro text-ink-soft">Today’s look</p>
                </div>
              ) : look ? (
                <>
                  <div className="mt-1 space-y-1">
                    {replyLines(look.text).map((l, i) => (
                      <p key={`${i}-${l}`} className="text-sm leading-relaxed text-ink">
                        {l}
                      </p>
                    ))}
                  </div>
                  {(draftFromMessage(look) || look.lookId) && (
                    <div className="mt-3 flex flex-wrap gap-3">
                      {draftFromMessage(look) && (
                        <button
                          type="button"
                          onClick={() => saveDraft(look.id)}
                          className="micro text-ink-soft hover:text-ink underline-offset-2 hover:underline"
                        >
                          {look.lookId ? "Saved" : "Save"}
                        </button>
                      )}
                      {draftFromMessage(look) && (
                        <button
                          type="button"
                          onClick={() => wearDraft(look.id)}
                          className="micro text-ink-soft hover:text-ink underline-offset-2 hover:underline"
                        >
                          Wear this
                        </button>
                      )}
                      {look.lookId && (
                        <Link
                          to="/lookbook"
                          search={{ look: look.lookId }}
                          className="micro text-ink-soft hover:text-ink underline-offset-2 hover:underline"
                        >
                          See on you →
                        </Link>
                      )}
                    </div>
                  )}
                </>
              ) : checking ? (
                <p data-outfit-loading className="mt-1 flex items-center gap-2 text-sm text-ink-soft">
                  <Loader2 className="size-4 animate-spin" /> {CHECK_LOADING_TEXT}
                </p>
              ) : busy ? (
                <p className="mt-1 flex items-center gap-2 text-sm text-ink-soft">
                  <Loader2 className="size-4 animate-spin" /> Considering the closet…
                </p>
              ) : (
                <p className="mt-1 text-sm text-ink-soft">Nothing yet.</p>
              )}
              {hintChip ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-stylist-chip
                    data-look-ask-hint
                    onClick={() => void send(hintChip)}
                    className="micro inline-flex min-h-[44px] items-center border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong hover:text-ink"
                  >
                    {hintChip}
                  </button>
                </div>
              ) : null}
              {thread.length === 0 && !busy && owned.length > 0 && !hintChip ? (
                <div data-stylist-chips className="mt-3 flex flex-wrap gap-2">
                  {STARTER_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      data-stylist-chip
                      onClick={() => void send(chip)}
                      className="micro border border-hairline px-3 py-2 text-ink-soft hover:border-hairline-strong hover:text-ink"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
            <StylistThread messages={thread} images={thumbs} />
            {checking ? (
              <p data-outfit-loading className="mt-2 flex items-center gap-2 px-4 text-sm text-ink-soft">
                <Loader2 className="size-4 animate-spin" /> {CHECK_LOADING_TEXT}
              </p>
            ) : busy ? (
              <p data-stylist-thinking className="mt-2 flex items-center gap-2 px-4 text-sm text-ink-soft">
                <Loader2 className="size-4 animate-spin" /> Thinking…
              </p>
            ) : null}
            <div className="mt-3 border-t border-hairline px-4 pt-3 pb-4">
              {form}
              {error ? (
                <p className="mt-2 text-sm text-accent">{error}</p>
              ) : null}
            </div>
            </>
            )}
          </div>
        </>
      ) : null}
      <button
        type="button"
        data-stylist-fab
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "fixed right-4 bottom-[calc(3.5rem+0.75rem+env(safe-area-inset-bottom))] z-50 h-11 rounded-full border bg-paper px-4 text-sm text-ink md:right-6 md:bottom-6",
          ring ? "border-accent" : "border-hairline",
        )}
      >
        Stylist
        {unread && !open ? (
          <span aria-hidden className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-accent" />
        ) : null}
      </button>
    </>
  );
}
