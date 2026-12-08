/** Building a composite key for tracking open questions raised during one run. */

/** Input of `buildQuestionKey`. */
type BuildQuestionKeyInput = Readonly<{ contract: string; id: string }>;

/** Builds a composite key for tracking questions raised during the current run. */
export function buildQuestionKey({ contract, id }: BuildQuestionKeyInput): string {
  return `${contract}\0${id}`;
}
