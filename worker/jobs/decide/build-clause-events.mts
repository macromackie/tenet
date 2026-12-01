/** Turning one verdict into its events: its question, if any, then its `clause` event. */
import { Option } from 'effect';
import type { Event } from '../../protocol/index.mts';
import type { Verdict } from './types.mts';

/** Input of `buildClauseEvents`. */
type BuildClauseEventsInput = { readonly contract: string; readonly verdict: Verdict };

/** Builds the events of one clause. `reason` is written only for an unverified clause, and `check` only when one failed. */
export function buildClauseEvents({ contract, verdict }: BuildClauseEventsInput): readonly Event[] {
  const { by, clause, costUsd, findings, state } = verdict;
  const base = { by, clause: clause.id, contract, cost_usd: costUsd, event: 'clause', findings, state } as const;
  const reasons = Option.map(verdict.reason, (why) => ({ reason: why }));
  const checks = Option.map(verdict.check, (failed) => ({ check: failed }));
  const reason = Option.getOrElse(reasons, () => ({}));
  const check = Option.getOrElse(checks, () => ({}));
  const asked = Option.toArray(verdict.question);
  const questions = asked.map((question): Event => ({ contract, event: 'question', question }));

  return [...questions, { ...base, ...reason, ...check }];
}
