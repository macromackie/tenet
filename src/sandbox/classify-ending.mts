import { constants } from 'node:os';
import { Option } from 'effect';
import type { Isolated } from '../protocol/index.mts';
import type { OutputTail, ProcessOutcome } from './process/index.mts';

/** A process killed by a signal is reported by bubblewrap and Docker as 128 plus the signal number. */
const SIGNAL_EXIT_BASE = 128;

/** Exit codes that mean the kernel ended the command for a limit: memory or CPU kill, CPU time and file size. */
const LIMIT_SIGNALS = [constants.signals.SIGKILL, constants.signals.SIGXCPU, constants.signals.SIGXFSZ] as const;
const LIMIT_CODES = LIMIT_SIGNALS.map((signal) => SIGNAL_EXIT_BASE + signal);
const LIMIT_EXIT_CODES: ReadonlySet<number> = new Set(LIMIT_CODES);

type ClassifyExitInput = Readonly<{ code: Option.Option<number>; ms: number; tail: OutputTail }>;

/** Input of the classification of one run. `isLimitHit` says the run's control group enforced a limit. */
type ClassifyEndingInput = Readonly<{ isLimitHit: boolean; outcome: ProcessOutcome; tail: OutputTail }>;

function classifyExit({ code, ms, tail }: ClassifyExitInput): Isolated {
  if (Option.exists(code, (value) => LIMIT_EXIT_CODES.has(value))) {
    return { ended: 'limit', exit: null, ms, ...tail };
  }

  return { ended: 'exit', exit: Option.getOrNull(code), ms, ...tail };
}

/**
 * Turn a process outcome and its output into how the sandboxed command ended. A run whose group enforced a limit
 * ends as `limit` even when its runtime turned the failure into an exit code.
 */
export function classifyEnding({ isLimitHit, outcome, tail }: ClassifyEndingInput): Isolated {
  const { ms } = outcome;

  if (Option.isSome(outcome.failure)) {
    return { ended: 'spawn', exit: null, ms, output: `the sandbox could not start: ${outcome.failure.value}`, truncated: false };
  }

  if (isLimitHit) {
    return { ended: 'limit', exit: null, ms, ...tail };
  }

  if (outcome.hasTimedOut) {
    return { ended: 'timeout', exit: null, ms, ...tail };
  }

  if (!outcome.hasStarted) {
    return { ended: 'spawn', exit: null, ms, ...tail };
  }

  return classifyExit({ code: outcome.code, ms, tail });
}
