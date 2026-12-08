/** Building one `Next` command suggestion for a report. */
import type { Next } from '../report/index.mts';

/** Input of `buildStep`. */
type BuildStepInput = Readonly<{ command: string; why: string }>;

/** Builds one `Next` command suggestion. */
export function buildStep({ command, why }: BuildStepInput): Next {
  return { command, why };
}
