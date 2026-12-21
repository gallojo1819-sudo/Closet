/** Sample rack is for a first visit only. Signed-in never loads it. */
export function allowSampleRack(signedIn: boolean): boolean {
  return !signedIn;
}
