/** Calculates the process exit code of a `Report`. */
import type { Command, Report, State } from './model/index.mts';

/** Every clause holds and no question is open. */
export const EXIT_HOLDS = 0;

/** At least one clause is violated. */
export const EXIT_VIOLATED = 1;

/** At least one clause is unverified or a question is open. */
export const EXIT_UNSETTLED = 2;

/** Tenet itself failed. */
export const EXIT_FAILED = 3;

/** The run was cancelled by signal. */
export const EXIT_CANCELLED = 130;

const ALWAYS_HOLDING_COMMANDS: ReadonlySet<Command> = new Set(['ask', 'home']);

type HasStateInput = { readonly report: Report; readonly state: State };

/** Input of `exitCode`. */
type ExitCodeInput = { readonly report: Report };

function hasState({ report, state }: HasStateInput): boolean {
  return report.contracts.some((contract) => contract.clauses.some((clause) => clause.state === state));
}

/**
 * Returns the exit code of `report`: `3` when Tenet failed, else `1` when a clause is violated, else `2` when
 * a clause is unverified or a question is open, else `0`. `home` and `ask` exit `0` unless Tenet failed.
 */
export function exitCode({ report }: ExitCodeInput): number {
  if (report.failure !== undefined) {
    return EXIT_FAILED;
  }

  if (ALWAYS_HOLDING_COMMANDS.has(report.command)) {
    return EXIT_HOLDS;
  }

  if (report.summary.violated > 0 || hasState({ report, state: 'violated' })) {
    return EXIT_VIOLATED;
  }

  const hasOpenQuestion = report.summary.questions > 0 || report.questions.length > 0;

  if (hasOpenQuestion || report.summary.unverified > 0 || hasState({ report, state: 'unverified' })) {
    return EXIT_UNSETTLED;
  }

  return EXIT_HOLDS;
}
