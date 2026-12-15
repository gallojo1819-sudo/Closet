/** Header control that opens the try-on photo sheet. */
export const TRYON_PHOTO_BUTTON = "Try-on photo";

/** The sheet title. */
export const TRYON_PHOTO_TITLE = "Your try-on photo";

export function missingRefPhotoMessage(): string {
  return `No reference photo yet. Tap ${TRYON_PHOTO_BUTTON} up top to add one.`;
}

/** The sheet's main button. "Add photo" until a photo can actually be shown. */
export function refPhotoLabel(opts: { busy: boolean; shown: string | null | undefined }): string {
  if (opts.busy) return "Saving…";
  return opts.shown ? "Replace photo" : "Add photo";
}
