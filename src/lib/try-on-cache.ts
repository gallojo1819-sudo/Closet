import { useEffect, useRef, useState } from "react";
import { fileFingerprint, getImage, isIdbKey } from "./images.ts";
import { coverHashOf } from "./plate.ts";
import { noteGarmentCoverBytes } from "./plate-pass.ts";
import { useCloset } from "./store.ts";
import { shortToken, tryOnCacheToken, tryOnStorageKey } from "./try-on.ts";
import type { Garment } from "./types.ts";

/** Ref-photo hash plus each piece's cover hash. Re-opening that tuple reads the cache. */
export async function tryOnCacheExtra(refKey: string, pieces: Garment[]): Promise<string> {
  await Promise.all(pieces.map((g) => noteGarmentCoverBytes(g)));
  const refBlob = await getImage(refKey);
  const refHash = refBlob ? await fileFingerprint(refBlob) : "noref";
  const rows: { id: string; coverHash: string }[] = [];
  for (const g of pieces) {
    let coverHash = coverHashOf(g.cutoutSrc) || coverHashOf(g.imageSrc);
    if (!coverHash && isIdbKey(g.cutoutSrc)) {
      const blob = await getImage(g.cutoutSrc);
      if (blob) coverHash = await fileFingerprint(blob);
    }
    rows.push({ id: g.id, coverHash: coverHash || shortToken(g.cutoutSrc || g.id) });
  }
  return tryOnCacheToken(refHash, rows);
}

export function useTryOnCacheKey(lookId: string, pieces: Garment[]): string {
  const refPhoto = useCloset((s) => s.refPhoto);
  const pieceKey = pieces
    .map((p) => `${p.id}\0${p.cutoutSrc ?? ""}\0${p.imageSrc ?? ""}`)
    .join("\n");
  const piecesRef = useRef(pieces);
  piecesRef.current = pieces;
  const [key, setKey] = useState("");
  useEffect(() => {
    if (!refPhoto) {
      setKey("");
      return;
    }
    let live = true;
    void tryOnCacheExtra(refPhoto, piecesRef.current).then((extra) => {
      if (live) setKey(tryOnStorageKey(extra));
    });
    return () => {
      live = false;
    };
  }, [lookId, refPhoto, pieceKey]);
  return key;
}
