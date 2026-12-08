/** Renders `--version` output from the command model. */
import { VERSION } from '../model/index.mts';

/** Renders the `--version` line from the command model. */
export function renderVersion(): string {
  return `tenet ${VERSION}\n`;
}
