/** Which way a clause is decided, from its receipt entry. */
import type { Clause, Contract, Reason } from '../../protocol/index.mts';

/** How a clause is decided: by its checks, by its keeper's reading, or not at all for a reason. */
export type Route =
  | { readonly kind: 'blocked'; readonly reason: Reason }
  | { readonly kind: 'reading' }
  | { readonly kind: 'script' };

/** Input of `readRoute`. */
type ReadRouteInput = { readonly clause: Clause; readonly contract: Contract };

/**
 * Routes a clause. A missing entry, or one without an exam, is `not_examined`. An exam the keeper failed, or one that
 * settled nothing, is `exam_failed`, as the engine says. Otherwise the entry's `settled_by` says whether checks or a
 * reading decide the clause. Whether an entry is still current is the CLI's decision: it sends only clauses whose
 * entries it found current, and a scan reports the others before it decides.
 */
export function readRoute({ clause, contract }: ReadRouteInput): Route {
  const entry = contract.receipt?.clauses[clause.id];

  if (entry?.exam === undefined) {
    return { kind: 'blocked', reason: 'not_examined' };
  }

  if (!entry.exam.passed || entry.settled_by === 'none') {
    return { kind: 'blocked', reason: 'exam_failed' };
  }

  return { kind: entry.settled_by };
}
