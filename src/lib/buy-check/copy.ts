/** User-facing lines for the buy check. Tests assert these strings. */

export const BUY_CHECK_TITLE = "Should I buy this?";

export const TAKE_PHOTO = "Take photo";

export const CHOOSE_PHOTO = "Choose photo or screenshot";

export const CHECKING = "Checking it against your closet…";

export const PICK_PIECE = "Which piece are you checking?";

export const CROP_AGAIN = "Crop to the one piece you're thinking about and try again.";

export const NOT_CLOTHES = "That doesn't look like a clothing piece.";

export const NOTHING_DOES_THIS_JOB = "Nothing in your closet does this job.";

export const NO_OUTFIT = "No outfit in your closet works with this piece yet.";

export const NOT_CHECKED = "Not checked";

export const NOT_CHECKED_WHY = "Your wardrobe is set to menswear, so dresses and skirts aren't checked.";

export const OVERLAP_ONLY = "Overlap check only";

export const BUY_HEADLINE = "Buy — fills a real gap";

export const SKIP_HEADLINE = "Skip — you already own this job";

export const MAYBE_OVERLAP = "Maybe — overlaps a little";

export const MAYBE_NO_OUTFIT = "Maybe — it doesn't make an outfit with your closet yet";

export const MAYBE_NOT_GAP = "Maybe — useful, but not a listed gap";

export const ADD_MORE_PIECES = "Add a few more pieces and Closet can check this against your gaps.";

export const BOUGHT_ADD = "I bought it — add to Closet";

export const CHECK_ANOTHER = "Check another";

export const ADD_THIS_PIECE = "Add this piece";

export const NOT_NOW = "Not now";

export const ASK_CATEGORY = "What kind of piece is this?";

export const MANUAL_NAME = "Short name";

export const CHECK_THIS = "Check this";

export const DROP_HINT = "Drop a photo or screenshot here, or paste one.";

export function overlapLine(n: number, colorWord: string, singular: string, plural: string): string {
  if (n <= 0) return NOTHING_DOES_THIS_JOB;
  const noun = n === 1 ? singular : plural;
  const color = colorWord ? `${colorWord} ` : "";
  const verb = n === 1 ? "does" : "do";
  return `You already have ${n} ${color}${noun} that ${verb} this job.`;
}

export function closeLine(n: number, singular: string, plural: string): string {
  const noun = n === 1 ? singular : plural;
  return `You also have ${n} ${noun} in other colours.`;
}

export function outfitHeading(n: number): string {
  if (n <= 0) return NO_OUTFIT;
  if (n === 1) return "1 outfit it makes with clothes you own";
  return `${n} outfits it makes with clothes you own`;
}

export function outfitCountSentence(n: number): string {
  if (n === 1) return "It makes 1 outfit with clothes you own.";
  return `It makes ${n} outfits with clothes you own.`;
}

export function gapWhy(title: string, outfits: number): string {
  return `This fills your What's Missing gap: ${title}. ${outfitCountSentence(outfits)}`;
}

export function usefulWhy(n: number): string {
  return `It makes ${n} outfits with clothes you own, and nothing you own does this job.`;
}
