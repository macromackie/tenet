/** Builds `Terminal` drawing options from environment settings and stream TTY status. */
import type { Terminal } from '../../report/index.mts';
import type { Environment } from '../environment/index.mts';

/** Input of `buildTerminal`. */
type BuildTerminalInput = Readonly<{
  environment: Environment;
  isTerminal: boolean;
  width: number;
}>;

/** Builds terminal rendering options: color only on a TTY without `NO_COLOR`, UTF-8 unless non-UTF-8 TTY. */
export function buildTerminal({ environment, isTerminal, width }: BuildTerminalInput): Terminal {
  return {
    isColorAllowed: !environment.screen.hasNoColor,
    isTerminal,
    isUtf8: environment.screen.isUtf8 || !isTerminal,
    width,
  };
}
