import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import {
  clearClosetMeta,
  dataUrlToBlob,
  deleteImage,
  getClosetMeta,
  getImage,
  imageKey,
  isIdbKey,
  putClosetMeta,
  putImage,
  refImageKey,
} from "./images";
import { SEED_GARMENTS, SEED_LOOKS } from "./seed";
import {
  applyShuffle,
  buildReshuffleRow,
  buildWeek,
  CHAPTER_CAP,
  comboKey,
  rackCanDress,
  enforcePieceCap,
  fillOccasionLooks,
  lookbookIsFrozen,
  lookCountMap,
  mergeWeekLooks,
  mondayISO,
  seenKey,
  stripRepeatBlazers,
} from "./lookbook";
import { scrubRack } from "./rack";
import { pickDropIds, type DailyPick, type PickResult } from "./drop-pick";
import { readExperiment } from "./experiment";
import { isOnePiece, onePieceConflicts, womenswearOn } from "./one-piece";
import { readCurrentWardrobeMode } from "./wardrobe-mode";
import { experimentOnlyLook } from "./stylist/legal";
import { todaySuggestions } from "./today-suggest";
import { freezeTodayConditions, freezeTodaySeason } from "./today-season";
import { runInEngine } from "./engine-client";
import {
  bindPersistWriter,
  mergeClosetPersist,
  openPersistGate,
  packPersist,
  persistGate,
  persistHasGarments,
  readClosetSeed,
  schedulePersistStorage,
  unpackPersist,
  type PersistedCloset,
  type SeenLooks,
} from "./store-persist";
import {
  lastWornDays,
  slotOf,
  todayOccasion,
  type House,
} from "./style";
import { isStoredOccasion, isStyleFamily, mapOccasion, occasionLabel, type DailyDrop, type Garment, type Look, type Occasion, type Season, type StyleFamily, type StylistMessage, type WearEntry, type WeatherSnap } from "./types";
import { getAccount, isAccountSignedIn } from "./cloud/account";
import { forgetCoverSha } from "./cloud/blobs";
import { noteRefPhotoEdit, noteUserEdit } from "./cloud/edit";
import { addLookTombstone, addTombstone, readTombstones } from "./cloud/tombstone";
import { allowSampleRack } from "./cloud/home";
import { mayRestoreDeviceCopy, readLocalOwner } from "./cloud/device-owner";
import { EMPTY_ACCOUNT_CONFIRM } from "./cloud/copy";
import { dressAcrossOccasions } from "./dress";
import { notifyGarmentRemoved, notifyLookRemoved, notifyLookSaved } from "./data/v2-port";
import { clearSkipCounts, emptyTaste, normalizeTaste, type TasteMemory } from "./taste";
import { todayNY, uid } from "./utils";

export { mergeClosetPersist, openPersistGate, persistGate };
export type { PersistedCloset };

type ClosetState = {
  garments: Garment[];
  looks: Look[];
  messages: StylistMessage[];
  /** Learned on this account. Empty until the closet earns it. */
  taste: TasteMemory;
  drop: DailyDrop | null;
  journal: WearEntry[];
  avoid: Record<string, number>;
  hydrated: boolean;
  /** IDB key for the full-body try-on photo, metadata only. */
  refPhoto: string | null;
  /** Compressed JPEG data URL backup of the body photo. */
  refPhotoBackup: string | null;
  /** Combo keys shown in Lookbook, per chapter. closet.v6 extra. */
  seenLooks: SeenLooks;
  addGarment: (
    g: Omit<Garment, "id" | "createdAt" | "archived" | "wornOn" | "demo"> & { id?: string },
    opts?: { quiet?: boolean },
  ) => string;
  updateGarment: (id: string, patch: Partial<Garment>, opts?: { quiet?: boolean }) => void;
  removeGarment: (id: string) => void;
  wearToday: (ids: string[]) => void;
  skipDrop: () => void;
  saveLook: (look: Omit<Look, "id" | "createdAt">) => string;
  removeLook: (id: string) => void;
  setDrop: (drop: DailyDrop) => void;
  /** True when a new look was written. Never writes an empty drop. skippedKeys: today's skipped combos, carried onto the new drop. */
  rerollDrop: (
    weather?: WeatherSnap,
    occasion?: Occasion | StyleFamily,
    previousIds?: string[],
    skippedKeys?: string[],
    daily?: DailyPick,
    season?: Season,
  ) => boolean;
  /** The same pick as rerollDrop, off the click. A newer tap drops an older reply. */
  rerollDropAsync: (
    weather?: WeatherSnap,
    occasion?: Occasion | StyleFamily,
    previousIds?: string[],
    skippedKeys?: string[],
    daily?: DailyPick,
    season?: Season,
  ) => Promise<boolean>;
  /** Experiment toggle: re-pick today's unworn look in memory. Not a Skip. */
  repickTodayForExperiment: (on: boolean) => void;
  swapDropPiece: (id: string) => void;
  removeDropPiece: (id: string) => void;
  toggleLock: (id: string) => void;
  pushMessage: (m: Omit<StylistMessage, "id" | "createdAt">) => string;
  stampMessage: (id: string, patch: Partial<Pick<StylistMessage, "lookId" | "text" | "garmentIds" | "draftName" | "draftOccasion" | "technique">>) => void;
  setTaste: (taste: TasteMemory) => void;
  setRefPhoto: (key: string | null, backup?: string | null) => void;
  restoreRefPhoto: () => Promise<void>;
  restoreFromIdbMeta: () => Promise<void>;
  purgeDemoRack: () => void;
  ensureLookbook: (salt?: number) => void;
  ensureOccasionBook: (occasion: Occasion, season?: Season, house?: House) => void;
  shuffleChapter: (occasion: Occasion, season?: Season, house?: House) => number;
  resetChapter: (occasion: Occasion, season?: Season, house?: House) => void;
  markSeen: (occasion: Occasion, keys: string[], house?: House) => void;
  keepLook: (id: string, patch?: { garmentIds?: string[]; name?: string }) => void;
  outfitWith: (lockedIds: string[], occasion?: Occasion | StyleFamily, house?: House) => Look | null;
  thisWeek: Look[];
  skipCount: number;
  reshuffleCount: number;
  reshuffleWeek: (house?: House, occasion?: Occasion, season?: Season) => number;
  /** Memory-only weekday row for the Today strip. Does not touch looks or closet.v6. */
  fillThisWeek: (season?: Season) => number;
  loadSample: () => void;
  emptyCloset: (opts?: { sample?: boolean }) => void;
  importCloset: (payload: {
    garments: Garment[];
    looks: Look[];
    journal: WearEntry[];
    avoid: Record<string, number>;
    drop: DailyDrop | null;
  }) => void;
};

/** Marks a drop the user set on this device. Stamped only while the persist gate is open. */
function stampDrop<T extends DailyDrop>(drop: T): T {
  return persistGate.open ? { ...drop, setAt: new Date().toISOString() } : drop;
}

function liveCount(ids: readonly string[], garments: Garment[]): number {
  return ids.filter((id) => garments.some((g) => g.id === id && !g.archived)).length;
}

const guardedStorage: StateStorage = {
  getItem: async (name) => {
    let raw: string | null = null;
    if (typeof localStorage !== "undefined") {
      try {
        raw = localStorage.getItem(name);
      } catch {
        raw = null;
      }
    }
    if (persistHasGarments(raw)) {
      openPersistGate();
      return raw;
    }
    try {
      const meta = await getClosetMeta();
      const copyOwner = typeof meta?.owner === "string" ? meta.owner : null;
      if (
        meta &&
        Array.isArray(meta.garments) &&
        meta.garments.length > 0 &&
        mayRestoreDeviceCopy({
          localOwner: readLocalOwner(),
          copyOwner,
          signedInUserId: null,
        })
      ) {
        const packed = packPersist(meta as PersistedCloset);
        if (typeof localStorage !== "undefined") {
          try {
            localStorage.setItem(name, packed);
          } catch {
            /* quota */
          }
        }
        openPersistGate();
        return packed;
      }
    } catch {
      /* IDB unavailable */
    }
    openPersistGate();
    return raw;
  },
  setItem: (name, value) => {
    schedulePersistStorage(name, value);
  },
  removeItem: (name) => {
    if (typeof localStorage === "undefined") return;
    try {
      localStorage.removeItem(name);
    } catch {
      /* */
    }
  },
};

bindPersistWriter((name, value) => {
  if (!persistGate.open) return;
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(name, value);
    } catch {
      /* quota / private mode */
    }
  }
  const state = unpackPersist(value);
  /* An empty rack is not written to IndexedDB. The gate already blocked the empty first tick.
     Account switch overwrites the copy itself, even when the replacement is empty. */
  if (state && state.garments.length > 0) {
    void putClosetMeta({ ...state, owner: readLocalOwner() }).catch(() => {});
  }
});

/**
 * Synchronous closet.v6 read for the first client paint. Applied by AppShell in a layout
 * effect (before paint, after React has hydrated the server HTML), never in the store's
 * initial state: an initial state with garments made the client's first render disagree
 * with the server's ("142 pieces" vs "0 pieces"), a hydration error on every load.
 */
export function bootCloset(): PersistedCloset | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return readClosetSeed(localStorage.getItem("closet.v6"), readTombstones());
  } catch {
    return null;
  }
}

/** The store fields a boot seed fills. */
export function seedState(seed: PersistedCloset): Partial<ClosetState> {
  return {
    garments: seed.garments,
    looks: seed.looks ?? [],
    messages: seed.messages ?? [],
    taste: seed.taste ? normalizeTaste(seed.taste) : emptyTaste(),
    drop: seed.drop ?? null,
    journal: seed.journal ?? [],
    avoid: seed.avoid ?? {},
    refPhoto: seed.refPhoto ?? null,
    refPhotoBackup: seed.refPhotoBackup ?? null,
    seenLooks: seed.seenLooks ?? {},
  };
}

let dropGen = 0;
let fillGen = 0;
let lookbookGen = 0;
/** Today's look from before Experiment was turned on. Memory only. */
let beforeExperiment: DailyDrop | null = null;

function dropKey(ids: readonly string[]): string {
  return comboKey([...ids]);
}

function ownedLive(id: string, garments: Garment[]): boolean {
  return garments.some((g) => g.id === id && !g.archived);
}

function weatherNote(occ: string): string {
  const name = occasionLabel(occ);
  return `No ${name || occ} look for this weather today`;
}

function applyDropPick(
  get: () => { garments: Garment[]; drop: DailyDrop | null },
  set: (partial: { drop: DailyDrop }) => void,
  result: PickResult,
  previousIds?: string[],
): boolean {
  const { ids, occ, moment, lockedIds, sameDay, todaySkipped, shownWeather, noJacket } = result;
  const prev = get().drop;
  const picked = ids.map((id) => get().garments.find((g) => g.id === id)).filter((g): g is Garment => Boolean(g));
  const mode = readCurrentWardrobeMode();
  const hasCore = womenswearOn(mode) && picked.some((g) => isOnePiece(g)) && !onePieceConflicts(picked) && picked.some((g) => slotOf(g) === "footwear")
    ? true
    : picked.some((g) => slotOf(g) === "top" || slotOf(g) === "dress") &&
      picked.some((g) => slotOf(g) === "bottom") &&
      picked.some((g) => slotOf(g) === "footwear");
  if (!hasCore) {
    /* Nothing legal. Never save an empty drop. Today's sound look stays, on the asked occasion. */
    if (prev && sameDay && liveCount(prev.garmentIds, get().garments) >= 2) {
      set({
        drop: stampDrop({
          ...prev,
          occasion: occ,
          weather: shownWeather,
          lockNote: noJacket ? weatherNote(String(occ)) : "No other look fits right now. This one stays.",
        }),
      });
    }
    return false;
  }
  let lockNote: string | null = null;
  if (lockedIds.length && previousIds?.length) {
    const unlockedPrev = previousIds.filter((id) => !lockedIds.includes(id));
    const unlockedNext = ids.filter((id) => !lockedIds.includes(id));
    const moved = unlockedPrev.some((id) => !unlockedNext.includes(id));
    if (moved) {
      const names = lockedIds
        .map((id) => get().garments.find((g) => g.id === id)?.name)
        .filter((n): n is string => Boolean(n));
      if (names.length) lockNote = `Locked: ${names.join(", ")} — rest of the look moved.`;
    }
  }
  set({
    drop: stampDrop({
      date: todayNY(),
      garmentIds: ids,
      worn: false,
      verdict: "pending",
      weather: shownWeather,
      occasion: occ,
      moment,
      lockedIds,
      lockNote,
      ...(sameDay && todaySkipped.length ? { skippedKeys: todaySkipped } : {}),
    }),
  });
  return true;
}

export const useCloset = create<ClosetState>()(
  persist(
    (set, get) => {
      return {
      garments: [],
      looks: [],
      messages: [],
      taste: emptyTaste(),
      drop: null,
      journal: [],
      avoid: {},
      hydrated: false,
      refPhoto: null,
      refPhotoBackup: null,
      seenLooks: {},
      thisWeek: [],
      skipCount: 0,
      reshuffleCount: 0,
      addGarment: (input, opts) => {
        const id = input.id ?? uid("g");
        const garment: Garment = {
          ...input,
          id,
          demo: false,
          archived: false,
          wornOn: [],
          createdAt: new Date().toISOString(),
        };
        set((s) => {
          const replacingDemo = s.garments.some((g) => g.demo);
          const wasEmpty = s.garments.filter((g) => !g.archived && !g.demo).length === 0;
          const rest = replacingDemo ? s.garments.filter((g) => !g.demo) : s.garments;
          const garments = [garment, ...rest];
          const allowed = new Set(garments.map((g) => g.id));
          return {
            garments,
            looks: replacingDemo
              ? s.looks.filter((l) => l.garmentIds.every((gid) => allowed.has(gid)))
              : s.looks,
            drop: replacingDemo || wasEmpty ? null : s.drop,
            journal: replacingDemo ? [] : s.journal,
            avoid: replacingDemo ? {} : s.avoid,
          };
        });
        if (!opts?.quiet) get().ensureLookbook();
        noteUserEdit();
        return id;
      },
      updateGarment: (id, patch, opts) => {
        if ("cutoutSrc" in patch) forgetCoverSha(id);
        set((s) => ({
          garments: s.garments.map((g) => (g.id === id ? { ...g, ...patch } : g)),
        }));
        if (!opts?.quiet) noteUserEdit();
      },
      removeGarment: (id) => {
        const g = get().garments.find((x) => x.id === id);
        for (const src of [g?.imageSrc, g?.cutoutSrc, g ? imageKey(g.id, "t") : "", g ? imageKey(g.id, "r") : ""]) {
          if (isIdbKey(src)) void deleteImage(src).catch(() => {});
        }
        addTombstone(id);
        const strip = (ids: string[]) => ids.filter((gid) => gid !== id);
        set((s) => ({
          garments: s.garments.filter((g) => g.id !== id),
          looks: s.looks
            .map((l) => ({ ...l, garmentIds: strip(l.garmentIds) }))
            .filter((l) => l.garmentIds.length >= 2),
          thisWeek: s.thisWeek
            .map((l) => ({ ...l, garmentIds: strip(l.garmentIds) }))
            .filter((l) => l.garmentIds.length >= 2),
          journal: s.journal
            .map((j) => ({ ...j, garmentIds: strip(j.garmentIds) }))
            .filter((j) => j.garmentIds.length > 0),
          avoid: Object.fromEntries(Object.entries(s.avoid).filter(([gid]) => gid !== id)),
          drop: s.drop
            ? (() => {
                const garmentIds = strip(s.drop.garmentIds);
                const lockedIds = strip(s.drop.lockedIds ?? []);
                if (garmentIds.length < 2) return null;
                return { ...s.drop, garmentIds, lockedIds };
              })()
            : s.drop,
        }));
        noteUserEdit();
        notifyGarmentRemoved(id);
      },
      wearToday: (ids) => {
        const day = todayNY();
        const drop = get().drop;
        set((s) => {
          const avoid = { ...s.avoid };
          for (const id of ids) delete avoid[id];
          const entry: WearEntry = {
            date: day,
            garmentIds: ids,
            verdict: "worn",
            occasion: drop?.occasion,
          };
          return {
            garments: s.garments.map((g) =>
              ids.includes(g.id) && !g.wornOn.includes(day)
                ? { ...g, wornOn: [...g.wornOn, day] }
                : g,
            ),
            drop: s.drop ? stampDrop({ ...s.drop, worn: true, verdict: "worn" }) : s.drop,
            journal: [entry, ...s.journal.filter((j) => j.date !== day)].slice(0, 60),
            avoid,
          };
        });
        noteUserEdit();
      },
      skipDrop: () => {
        const drop = get().drop;
        if (drop?.worn) return;
        if (!drop || drop.date !== todayNY() || liveCount(drop.garmentIds, get().garments) < 2) {
          /* Nothing real to skip. Make today's drop; log no skip. A family chip stays the chip. */
          const asked = drop && drop.date === todayNY() && isStyleFamily(drop.occasion) ? drop.occasion : todayOccasion(drop);
          get().rerollDrop(drop?.weather, asked);
          noteUserEdit();
          return;
        }
        const before = {
          journal: get().journal,
          skipCount: get().skipCount,
        };
        try {
          const skipped = drop.garmentIds;
          /* A skip means "not today", never a dislike: no avoid count, no taste veto. The combo is only kept off until the date changes. */
          const skippedKeys = [
            ...new Set([...(drop.date === todayNY() ? drop.skippedKeys ?? [] : []), comboKey(skipped)]),
          ];
          const chip = isStyleFamily(drop.occasion) ? drop.occasion : null;
          const entry: WearEntry = {
            date: todayNY(),
            garmentIds: skipped,
            verdict: "skipped",
            occasion: chip ?? todayOccasion(drop),
          };
          set({
            journal: [entry, ...before.journal.filter((j) => j.date !== todayNY())].slice(0, 60),
            skipCount: before.skipCount + 1,
          });
          const wrote = get().rerollDrop(drop.weather, chip ?? todayOccasion(drop), skipped, skippedKeys);
          if (!wrote) {
            /* The look stays, and its lockNote says so. No skip was taken. */
            set(before);
            return;
          }
          noteUserEdit();
        } catch {
          set({
            ...before,
            drop: stampDrop({
              ...get().drop!,
              lockNote: "Couldn't reshuffle — try again.",
            }),
          });
        }
      },
      saveLook: (look) => {
        const id = uid("l");
        const occasion = isStyleFamily(look.occasion) ? look.occasion : mapOccasion(look.occasion);
        const saved = {
          ...look,
          id,
          occasion,
          source: look.source ?? "manual",
          lookbook: look.lookbook ?? true,
          createdAt: new Date().toISOString(),
        };
        set((s) => ({ looks: [saved, ...s.looks] }));
        noteUserEdit();
        notifyLookSaved({
          id: saved.id,
          name: saved.name,
          occasion: saved.occasion,
          source: saved.source,
          lookbook: saved.lookbook ?? true,
          garmentIds: saved.garmentIds,
        });
        return id;
      },
      outfitWith: (lockedIds, occasion, house) => {
        const s = get();
        /* The asked occasion first, then each hero occasion the piece can be dressed for; null when none holds a look. */
        const dropOccasion = s.drop?.occasion;
        const fromDrop = isStyleFamily(dropOccasion) || isStoredOccasion(dropOccasion) ? dropOccasion : undefined;
        const wardrobe = readCurrentWardrobeMode();
        const dressed = dressAcrossOccasions({
          lockedIds,
          garments: s.garments,
          looks: s.looks,
          occasion: occasion ?? fromDrop ?? "out",
          weather: s.drop?.weather,
          journal: s.journal,
          house,
          taste: s.taste,
          ...(womenswearOn(wardrobe) ? { wardrobe } : {}),
        });
        if (!dressed) return null;
        const star =
          dressed.pieces.find((g) => dressed.lockedIds.includes(g.id)) ??
          dressed.pieces[0]!;
        const key = comboKey(dressed.garmentIds).replace(/\|/g, "_");
        return {
          id: `draft_${key}`,
          name: `${star.name} · ${dressed.occasion}`,
          occasion: dressed.occasion,
          garmentIds: dressed.garmentIds,
          source: "ai",
          lookbook: false,
          createdAt: new Date().toISOString(),
        };
      },
      keepLook: (id, patch) => {
        set((s) => ({
          looks: s.looks.map((l) =>
            l.id === id
              ? {
                  ...l,
                  source: "manual" as const,
                  lookbook: true,
                  occasion: isStyleFamily(l.occasion) ? l.occasion : mapOccasion(l.occasion),
                  ...(patch?.garmentIds ? { garmentIds: patch.garmentIds } : {}),
                  ...(patch?.name ? { name: patch.name } : {}),
                }
              : l,
          ),
        }));
        noteUserEdit();
      },
      removeLook: (id) => {
        addLookTombstone(id);
        set((s) => ({ looks: s.looks.filter((l) => l.id !== id) }));
        noteUserEdit();
        notifyLookRemoved(id);
      },
      setDrop: (drop) => set({ drop: stampDrop(drop) }),
      rerollDrop: (weather, occasion, previousIds, skippedKeys, daily, season) => {
        /* One pure assembly (drop-pick.ts): the same inputs Today and the stylist dock read before
           the pick lands, so the page and the store agree. */
        const wardrobe = readCurrentWardrobeMode();
        const result = pickDropIds(get(), { weather, occasion, previousIds, skippedKeys, daily, season, ...(readExperiment() ? { experiment: true as const } : {}), ...(womenswearOn(wardrobe) ? { wardrobe } : {}) });
        return applyDropPick(get, set, result, previousIds);
      },
      repickTodayForExperiment: (on) => {
        const drop = get().drop;
        const today = todayNY();
        if (!drop || drop.date !== today) return;
        if (drop.worn || drop.verdict === "worn") return;
        const garments = get().garments;
        const season = freezeTodaySeason(drop.weather?.f);
        const conditions = freezeTodayConditions(
          drop.weather ? { highF: drop.weather.highF, wet: drop.weather.wet, windy: drop.weather.windy } : null,
          today,
        );
        const daily: DailyPick = { season, ...(conditions ? { conditions } : {}) };
        const asked = isStyleFamily(drop.occasion) ? drop.occasion : todayOccasion(drop);
        const ctx = {
          occasion: asked,
          season,
          ...(drop.weather?.measured || typeof drop.weather?.f === "number" ? { weatherF: drop.weather?.f } : {}),
          ...(conditions ? { conditions: { highF: conditions.highF, wet: conditions.wet, windy: conditions.windy } } : {}),
          pool: garments,
          taste: get().taste,
        };
        const piecesOf = (ids: readonly string[]) =>
          ids.map((id) => garments.find((g) => g.id === id)).filter((g): g is Garment => Boolean(g));
        const writeIds = (ids: string[]) => {
          const current = get().drop;
          if (!current) return;
          set({
            drop: stampDrop({
              ...current,
              garmentIds: ids,
              worn: false,
              verdict: "pending",
              lockedIds: current.lockedIds,
              skippedKeys: current.skippedKeys,
              occasion: current.occasion,
              weather: current.weather,
            }),
          });
        };
        const wasOpen = persistGate.open;
        persistGate.open = false;
        try {
          if (on) {
            beforeExperiment = {
              ...drop,
              garmentIds: [...drop.garmentIds],
              ...(drop.lockedIds ? { lockedIds: [...drop.lockedIds] } : {}),
              ...(drop.skippedKeys ? { skippedKeys: [...drop.skippedKeys] } : {}),
              ...(drop.setAt ? { setAt: drop.setAt } : {}),
            };
            const beforeKey = dropKey(drop.garmentIds);
            const locked = drop.lockedIds ?? [];
            const keepsLocks = (ids: readonly string[]) => locked.every((id) => ids.includes(id));
            const wardrobeNow = readCurrentWardrobeMode();
            const result = pickDropIds(get(), {
              weather: drop.weather,
              occasion: asked,
              daily,
              experiment: true,
              ...(womenswearOn(wardrobeNow) ? { wardrobe: wardrobeNow } : {}),
            });
            if ((result.ids.length >= 3 || (womenswearOn(wardrobeNow) && result.ids.length >= 2)) && keepsLocks(result.ids) && dropKey(result.ids) !== beforeKey) {
              applyDropPick(get, set, result);
              const current = get().drop;
              if (current) {
                set({
                  drop: stampDrop({
                    ...current,
                    lockedIds: drop.lockedIds,
                    skippedKeys: drop.skippedKeys,
                    occasion: drop.occasion,
                    weather: drop.weather,
                    ...(drop.setAt ? { setAt: drop.setAt } : {}),
                  }),
                });
              }
            }
            const afterPick = get().drop;
            const pickPieces = piecesOf(afterPick?.garmentIds ?? []);
            const pickIsMix =
              Boolean(afterPick) &&
              dropKey(afterPick!.garmentIds) !== beforeKey &&
              experimentOnlyLook(pickPieces, ctx);
            if (!pickIsMix) {
              const alts = todaySuggestions(get(), {
                todayIds: drop.garmentIds,
                occasion: todayOccasion(drop),
                season,
                today,
                experiment: true,
                conditions,
                ...(womenswearOn(readCurrentWardrobeMode()) ? { wardrobe: readCurrentWardrobeMode() } : {}),
              });
              const mix = alts.alternates.find(
                (alt) =>
                  dropKey(alt.ids) !== beforeKey &&
                  keepsLocks(alt.ids) &&
                  experimentOnlyLook(alt.pieces, ctx),
              );
              if (mix) writeIds(mix.ids);
              else if (!afterPick || dropKey(afterPick.garmentIds) === beforeKey) {
                writeIds(drop.garmentIds);
              }
            }
            return;
          }
          const saved = beforeExperiment;
          beforeExperiment = null;
          const current = get().drop ?? drop;
          if (
            saved &&
            saved.date === today &&
            saved.garmentIds.length >= 2 &&
            saved.garmentIds.every((id) => ownedLive(id, garments))
          ) {
            set({
              drop: stampDrop({
                ...saved,
                lockedIds: current.lockedIds,
                skippedKeys: current.skippedKeys,
                occasion: current.occasion,
                weather: current.weather,
                ...(current.setAt ? { setAt: current.setAt } : saved.setAt ? { setAt: saved.setAt } : {}),
              }),
            });
            return;
          }
          const wardrobeNow = readCurrentWardrobeMode();
          const result = pickDropIds(get(), {
            weather: current.weather,
            occasion: asked,
            daily,
            experiment: false,
            ...(womenswearOn(wardrobeNow) ? { wardrobe: wardrobeNow } : {}),
          });
          if (result.ids.length >= 3 || (womenswearOn(wardrobeNow) && result.ids.length >= 2)) {
            applyDropPick(get, set, result);
            const next = get().drop;
            if (next) {
              set({
                drop: stampDrop({
                  ...next,
                  lockedIds: current.lockedIds,
                  skippedKeys: current.skippedKeys,
                  occasion: current.occasion,
                  weather: current.weather,
                  ...(current.setAt ? { setAt: current.setAt } : {}),
                }),
              });
            }
          }
        } finally {
          persistGate.open = wasOpen;
        }
      },
      rerollDropAsync: (weather, occasion, previousIds, skippedKeys, daily, season) => {
        const gen = ++dropGen;
        const state = get();
        const snap = {
          garments: state.garments,
          journal: state.journal,
          drop: state.drop,
          taste: state.taste,
          thisWeek: state.thisWeek,
          looks: state.looks,
          skipCount: state.skipCount,
          reshuffleCount: state.reshuffleCount,
        };
        return runInEngine<PickResult>({
          kind: "pickDropIds",
          state: snap,
          opts: { weather, occasion, previousIds, skippedKeys, daily, season, ...(readExperiment() ? { experiment: true as const } : {}), ...(womenswearOn(readCurrentWardrobeMode()) ? { wardrobe: readCurrentWardrobeMode() } : {}) },
        }).then((result) => {
          if (gen !== dropGen) return false;
          return applyDropPick(get, set, result, previousIds);
        }).catch(() => false);
      },
      toggleLock: (id) => {
        const drop = get().drop;
        if (!drop || !drop.garmentIds.includes(id)) return;
        const locked = new Set(drop.lockedIds ?? []);
        const locking = !locked.has(id);
        if (locking) locked.add(id);
        else locked.delete(id);
        /* A lock pins the piece. It writes nothing to taste. */
        set({
          drop: stampDrop({ ...drop, lockedIds: [...locked], lockNote: drop.lockNote ?? null }),
        });
        noteUserEdit();
      },
      removeDropPiece: (id) => {
        const drop = get().drop;
        if (!drop) return;
        if (drop.garmentIds.length <= 2) return;
        if (!drop.garmentIds.includes(id)) return;
        const locked = (drop.lockedIds ?? []).filter((x) => x !== id);
        set({
          drop: stampDrop({
            ...drop,
            garmentIds: drop.garmentIds.filter((gid) => gid !== id),
            lockedIds: locked,
          }),
        });
      },
      swapDropPiece: (id) => {
        const drop = get().drop;
        if (!drop) return;
        if ((drop.lockedIds ?? []).includes(id)) return;
        const current = get().garments.find((g) => g.id === id);
        if (!current) return;
        const used = new Set(drop.garmentIds);
        const slot = slotOf(current) ?? current.category;
        const pool = get()
          .garments.filter(
            (g) =>
              !g.archived &&
              (!g.demo || current.demo) &&
              (slotOf(g) ?? g.category) === slot &&
              !used.has(g.id),
          )
          .sort((a, b) => (lastWornDays(b) ?? Number.POSITIVE_INFINITY) - (lastWornDays(a) ?? Number.POSITIVE_INFINITY));
        const next = pool[0];
        if (!next) return;
        set({
          drop: stampDrop({
            ...drop,
            worn: false,
            verdict: "pending",
            garmentIds: drop.garmentIds.map((gid) => (gid === id ? next.id : gid)),
          }),
        });
        noteUserEdit();
      },
      pushMessage: (m) => {
        const id = uid("m");
        set((s) => ({
          messages: [...s.messages, { ...m, id, createdAt: new Date().toISOString() }],
        }));
        return id;
      },
      setTaste: (taste) => {
        const next = normalizeTaste(taste);
        if (JSON.stringify(next) === JSON.stringify(get().taste)) return;
        set({ taste: next });
        noteUserEdit();
      },
      stampMessage: (id, patch) => {
        set((s) => ({
          messages: s.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)),
        }));
      },
      fillThisWeek: (season) => {
        const s = get();
        if (s.thisWeek.length >= 3) return s.thisWeek.length;
        const mode = readCurrentWardrobeMode();
        if (!rackCanDress(s.garments, womenswearOn(mode) ? mode : undefined)) return 0;
        const opts = {
          season,
          weather: s.drop?.weather,
          salt: s.reshuffleCount,
          cap: 7,
          taste: s.taste,
          today: todayNY(),
          ...(womenswearOn(mode) ? { wardrobe: mode } : {}),
        };
        const land = (row: Look[]) => {
          if (get().thisWeek.length >= 3) return get().thisWeek.length;
          if (get().looks.length !== s.looks.length) return get().thisWeek.length;
          set({ thisWeek: row });
          return row.length;
        };
        if (typeof window === "undefined") {
          try {
            return land(buildReshuffleRow(s.garments, "weekday", opts));
          } catch {
            return 0;
          }
        }
        const gen = ++fillGen;
        void runInEngine<Look[]>({ kind: "buildReshuffleRow", garments: s.garments, occasion: "weekday", opts }).then((row) => {
          if (gen !== fillGen) return;
          land(row);
        }).catch(() => {});
        return 0;
      },
      reshuffleWeek: (house, occasion, season) => {
        const s = get();
        if (!s.hydrated || s.garments.length === 0) return 0;
        try {
          const n = s.reshuffleCount + 1;
          const occ = mapOccasion(occasion ?? s.drop?.occasion ?? "weekday");
          const excludeKeys = s.thisWeek.map((l) => comboKey(l.garmentIds));
          const row = buildReshuffleRow(s.garments, occ, {
            house,
            season,
            excludeKeys,
            usedCount: lookCountMap(s.looks),
            replacing: s.thisWeek,
            salt: n,
            taste: s.taste,
            today: todayNY(),
          });
          set({ thisWeek: row, reshuffleCount: n });
          return row.length;
        } catch {
          return 0;
        }
      },
      ensureLookbook: () => {
        const s = get();
        if (!s.hydrated) return;
        if (s.garments.length === 0) return;
        if (lookbookIsFrozen(s.looks)) return;
        const monday = mondayISO();
        const weekN = s.looks.filter((l) => l.id.startsWith(`week_${monday}_`)).length;
        if (weekN >= 7) return;
        const opts = {
          excludeKeys: s.looks.filter((l) => l.id.startsWith("week_")).map((l) => comboKey(l.garmentIds)),
          usedCount: [...lookCountMap(s.looks).entries()] as [string, number][],
        };
        const land = (week: Look[]) => {
          if (lookbookIsFrozen(get().looks)) return;
          set({ looks: mergeWeekLooks(get().looks, week) });
        };
        if (typeof window === "undefined") {
          land(buildWeek(s.garments, undefined, { excludeKeys: opts.excludeKeys, usedCount: new Map(opts.usedCount) }));
          return;
        }
        const gen = ++lookbookGen;
        void runInEngine<Look[]>({ kind: "buildWeek", garments: s.garments, opts }).then((week) => {
          if (gen !== lookbookGen) return;
          land(week);
        }).catch(() => {});
      },
      ensureOccasionBook: (occasion, season, house) => {
        const s = get();
        if (!s.hydrated) return;
        const occ = mapOccasion(occasion);
        const trimmed = enforcePieceCap(
          stripRepeatBlazers(s.looks, s.garments),
          s.garments,
        );
        const byId = new Map(s.garments.map((g) => [g.id, g]));
        const fitting = trimmed.filter((l) => {
          if (!l.lookbook || mapOccasion(l.occasion) !== occ) return false;
          const pieces = l.garmentIds
            .map((id) => byId.get(id))
            .filter((g): g is Garment => Boolean(g));
          if (pieces.length < 3) return false;
          return true;
        });
        if (fitting.length >= CHAPTER_CAP) {
          if (trimmed.length !== s.looks.length) set({ looks: trimmed });
          return;
        }
        const bucket = seenKey(occ, house);
        let extra = fillOccasionLooks(
          s.garments,
          trimmed,
          occ,
          Math.max(3, CHAPTER_CAP),
          new Set(s.seenLooks[bucket] ?? []),
          undefined,
          house,
        );
        if (fitting.length + extra.length < 3 && house) {
          extra = [
            ...extra,
            ...fillOccasionLooks(
              s.garments,
              [...trimmed, ...extra],
              occ,
              3,
              new Set(s.seenLooks[bucket] ?? []),
            ),
          ];
        }
        if (!extra.length) {
          if (trimmed.length !== s.looks.length) set({ looks: trimmed });
          return;
        }
        set({
          looks: [...trimmed, ...extra],
          seenLooks: {
            ...s.seenLooks,
            [bucket]: [
              ...new Set([
                ...(s.seenLooks[bucket] ?? []),
                ...extra.map((l) => comboKey(l.garmentIds)),
              ]),
            ],
          },
        });
      },
      shuffleChapter: (occasion, season, house) => {
        const s = get();
        const occ = mapOccasion(occasion);
        const bucket = seenKey(occ, house);
        let next = applyShuffle(
          s.garments,
          s.looks,
          occ,
          s.seenLooks[bucket] ?? [],
          undefined,
          undefined,
          house,
        );
        if (next.added.length === 0) {
          next = applyShuffle(s.garments, s.looks, occ, [], undefined, undefined, house);
        }
        set({
          looks: next.looks,
          seenLooks: { ...s.seenLooks, [bucket]: next.seen },
        });
        return next.added.length;
      },
      resetChapter: (occasion, season, house) => {
        const s = get();
        const occ = mapOccasion(occasion);
        const bucket = seenKey(occ, house);
        const next = applyShuffle(s.garments, s.looks, occ, [], undefined, season, house);
        set({
          looks: next.looks,
          seenLooks: { ...s.seenLooks, [bucket]: next.seen },
        });
      },
      markSeen: (occasion, keys, house) => {
        const occ = mapOccasion(occasion);
        const bucket = seenKey(occ, house);
        set((s) => {
          const prev = s.seenLooks[bucket] ?? [];
          const merged = [...new Set([...prev, ...keys])];
          if (merged.length === prev.length) return s;
          return { seenLooks: { ...s.seenLooks, [bucket]: merged } };
        });
      },
      setRefPhoto: (key, backup) => {
        noteRefPhotoEdit();
        if (key === null) {
          const prev = get().refPhoto;
          if (prev && isIdbKey(prev)) void deleteImage(prev).catch(() => {});
          set({ refPhoto: null, refPhotoBackup: null });
          noteUserEdit();
          return;
        }
        set({
          refPhoto: key,
          ...(backup !== undefined ? { refPhotoBackup: backup } : {}),
        });
        noteUserEdit();
      },
      purgeDemoRack: () => {
        const s = get();
        const next = scrubRack(s);
        for (const id of next.purgedIds) {
          for (const kind of ["o", "c", "t", "r"] as const) {
            void deleteImage(imageKey(id, kind)).catch(() => {});
          }
        }
        const { purgedIds, ...rest } = next;
        void purgedIds;
        if (
          rest.garments.length !== s.garments.length ||
          rest.looks.length !== s.looks.length
        ) {
          set(rest);
        }
      },
      restoreFromIdbMeta: async () => {
        if (get().garments.length > 0) return;
        const meta = await getClosetMeta();
        if (!meta || !Array.isArray(meta.garments) || meta.garments.length === 0) return;
        const copyOwner = typeof meta.owner === "string" ? meta.owner : null;
        if (
          !mayRestoreDeviceCopy({
            localOwner: readLocalOwner(),
            copyOwner,
            signedInUserId: getAccount().user?.id ?? null,
          })
        ) {
          return;
        }
        set({
          garments: meta.garments as Garment[],
          looks: Array.isArray(meta.looks) ? (meta.looks as Look[]) : get().looks,
          journal: Array.isArray(meta.journal) ? (meta.journal as WearEntry[]) : get().journal,
          avoid: clearSkipCounts(),
          drop: "drop" in meta ? ((meta.drop as DailyDrop | null) ?? null) : get().drop,
          seenLooks:
            meta.seenLooks && typeof meta.seenLooks === "object"
              ? (meta.seenLooks as SeenLooks)
              : get().seenLooks,
          refPhoto:
            typeof meta.refPhoto === "string" || meta.refPhoto === null
              ? (meta.refPhoto as string | null)
              : get().refPhoto,
          refPhotoBackup:
            typeof meta.refPhotoBackup === "string" || meta.refPhotoBackup === null
              ? (meta.refPhotoBackup as string | null)
              : get().refPhotoBackup,
          messages: Array.isArray(meta.messages)
            ? (meta.messages as StylistMessage[])
            : get().messages,
          taste: meta.taste ? normalizeTaste(meta.taste) : get().taste,
        });
        get().purgeDemoRack();
      },
      restoreRefPhoto: async () => {
        const meta = await getClosetMeta().catch(() => null);
        const copyOwner = typeof meta?.owner === "string" ? meta.owner : null;
        const localOwner = readLocalOwner();
        if (
          !mayRestoreDeviceCopy({
            localOwner,
            copyOwner,
            signedInUserId: getAccount().user?.id ?? null,
          })
        ) {
          return;
        }
        /* After an account switch the closet copy is empty. A leftover selfie blob is not this user's. */
        if (localOwner && !meta) return;
        const s = get();
        const key = s.refPhoto && isIdbKey(s.refPhoto) ? s.refPhoto : refImageKey();
        try {
          const existing = await getImage(key);
          if (existing) {
            if (s.refPhoto !== key) set({ refPhoto: key });
            return;
          }
        } catch {
          /* fall through to backup */
        }
        const backup = s.refPhotoBackup;
        if (!backup || !backup.startsWith("data:")) return;
        try {
          await putImage(refImageKey(), dataUrlToBlob(backup));
          set({ refPhoto: refImageKey() });
        } catch {
          /* IDB still unavailable */
        }
      },
      loadSample: () => {
        if (!allowSampleRack(isAccountSignedIn())) return;
        set({
          garments: SEED_GARMENTS,
          looks: SEED_LOOKS,
          messages: [],
          taste: emptyTaste(),
          drop: null,
          journal: [],
          avoid: {},
          seenLooks: {},
          thisWeek: [],
          skipCount: 0,
          reshuffleCount: 0,
        });
        get().ensureLookbook();
      },
      emptyCloset: (opts) => {
        if (!opts?.sample && typeof window !== "undefined" && isAccountSignedIn()) {
          if (!window.confirm(EMPTY_ACCOUNT_CONFIRM)) return;
        }
        const wipingAccount = !opts?.sample && isAccountSignedIn();
        if (wipingAccount) {
          for (const g of get().garments) addTombstone(g.id);
          for (const l of get().looks) addLookTombstone(l.id);
        }
        set({
          garments: [],
          looks: [],
          messages: [],
          taste: emptyTaste(),
          drop: null,
          journal: [],
          avoid: {},
          seenLooks: {},
          thisWeek: [],
          skipCount: 0,
          reshuffleCount: 0,
        });
        if (wipingAccount) noteUserEdit();
        void clearClosetMeta().catch(() => {});
        // Joe's body photo stays. Only Fit → Remove deletes it.
      },
      importCloset: (payload) => {
        const next = scrubRack({
          garments: payload.garments,
          looks: payload.looks,
          journal: payload.journal,
          drop: payload.drop,
        });
        const { purgedIds, ...rest } = next;
        void purgedIds;
        set({
          garments: rest.garments,
          looks: rest.looks,
          journal: rest.journal,
          avoid: clearSkipCounts(),
          drop: rest.drop,
        });
        get().ensureLookbook();
      },
    };
    },
    {
      name: "closet.v6",
      skipHydration: true,
      storage: createJSONStorage(() => guardedStorage),
      partialize: (s): PersistedCloset => ({
        garments: s.garments,
        looks: s.looks,
        journal: s.journal,
        avoid: s.avoid,
        drop: s.drop,
        refPhoto: s.refPhoto,
        refPhotoBackup: s.refPhotoBackup,
        messages: s.messages,
        seenLooks: s.seenLooks,
        taste: s.taste,
      }),
      merge: (persisted, current) => mergeClosetPersist(persisted, current),
      onRehydrateStorage: () => (_state, error) => {
        if (error) console.error("[closet] rehydrate failed", error);
        openPersistGate();
      },
    },
  ),
);

export { pickDrop, type DailyPick } from "./drop-pick";
