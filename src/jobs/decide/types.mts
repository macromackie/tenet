/** Types of the decision pipeline. */
import type { Option } from 'effect';
import type { Clause, Contract, FailedCheck, Finding, Question, Reason, State } from '../../protocol/index.mts';
import type { Ports } from '../ports/index.mts';

/** Who decided a clause, as the `clause` event names it. */
export type DecidedBy = 'none' | 'reading' | 'script' | 'second_reader';

/** The verdict on one clause, before it becomes events. */
export type Verdict = {
  readonly by: DecidedBy;
  readonly check: Option.Option<FailedCheck>;
  readonly clause: Clause;
  readonly costUsd: number;
  readonly findings: readonly Finding[];
  readonly question: Option.Option<Question>;
  readonly reason: Option.Option<Reason>;
  readonly state: State;
};

/** The work on one contract: its ports, the contract, and the diff its keeper is given (null without a base). */
export type ContractWork = {
  readonly contract: Contract;
  // ast-grep-ignore: absent-literal-types-typescript -- The keeper's `check` takes a missing diff as null.
  readonly diff: string | null;
  readonly ports: Ports;
};
