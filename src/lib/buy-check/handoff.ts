import { deleteImage, getImage, putImage } from "../images.ts";

export const BUY_CHECK_PENDING_KEY = "idb:pending:buy-check";

export const BUY_CHECK_PENDING_FLAG = "closet.pending.buycheck";

export async function stageBoughtPhoto(blob: Blob): Promise<void> {
  await putImage(BUY_CHECK_PENDING_KEY, blob);
  try {
    sessionStorage.setItem(BUY_CHECK_PENDING_FLAG, "1");
  } catch {
    /* sessionStorage can be blocked; the key still holds the photo. */
  }
}

export function boughtPending(): boolean {
  try {
    return sessionStorage.getItem(BUY_CHECK_PENDING_FLAG) === "1";
  } catch {
    return false;
  }
}

export async function loadBoughtPhoto(): Promise<File | null> {
  if (!boughtPending()) return null;
  const blob = await getImage(BUY_CHECK_PENDING_KEY);
  if (!blob) return null;
  return new File([blob], "buy-check.jpg", { type: blob.type || "image/jpeg" });
}

export async function clearBoughtPhoto(): Promise<void> {
  try {
    sessionStorage.removeItem(BUY_CHECK_PENDING_FLAG);
  } catch {
    /* ignore */
  }
  await deleteImage(BUY_CHECK_PENDING_KEY).catch(() => {});
}
