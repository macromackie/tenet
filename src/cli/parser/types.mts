/** Parsed CLI argument types: flags, invocations, and parser outcomes. */
import type { Option } from 'effect';
import type { Verb } from '../model/index.mts';

/** The parsed flags of one CLI run. */
export type Flags = Readonly<{
  budgetUsd: Option.Option<number>;
  includeAll: boolean;
  isPrivate: boolean;
  timeLimitSeconds: Option.Option<number>;
  useJson: boolean;
}>;

/** One parsed command line: verb, flags, and positional values keyed by argument name. */
export type Invocation = Readonly<{
  flags: Flags;
  values: ReadonlyMap<string, readonly string[]>;
  verb: Verb;
}>;

/** Outcome of parsing one command line. */
export type Parsed =
  | Readonly<{ kind: 'help'; text: string }>
  | Readonly<{ invocation: Invocation; kind: 'run' }>
  | Readonly<{ kind: 'usage'; message: string; useJson: boolean }>;
