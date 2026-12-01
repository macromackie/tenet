/** Message cleaning for the `done` event. */

/** Input of `stripControl`. */
type StripControlInput = { readonly text: string };

const CONTROL_RUNS = /\p{Cc}+/gv;

/** Replaces each run of control characters with one space and trims the ends, so a message is one clean line. */
export function stripControl({ text }: StripControlInput): string {
  return text.replaceAll(CONTROL_RUNS, ' ').trim();
}
