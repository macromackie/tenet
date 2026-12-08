/** Deciding the listed clauses of one contract on the project as it is, as verdicts not yet turned into events. */
import { Option } from 'effect';
import type { Clause, Contract, Reason } from '../../protocol/index.mts';
import type { Captured, Ports } from '../ports/index.mts';
import { buildVerdict } from './build-verdict.mts';
import { decideByChecks } from './decide-by-checks.mts';
import { decideByReading } from './decide-by-reading.mts';
import type { ContractWork, Verdict } from './types.mts';

/** How a clause is decided: by its checks, by its keeper's reading, or not at all for a reason. */
type Route =
  | { readonly kind: 'blocked'; readonly reason: Reason }
  | { readonly kind: 'reading' }
  | { readonly kind: 'script' };

/** Input of `readRoute`. */
type ReadRouteInput = { readonly clause: Clause; readonly contract: Contract };

/**
 * Routes a clause. A missing entry, or one without an exam, is `not_examined`. An exam the keeper failed, or one that
 * settled nothing, is `exam_failed`, as the engine says. Otherwise the entry's `settled_by` says whether checks or a
 * reading decide the clause.
 */
function readRoute({ clause, contract }: ReadRouteInput): Route {
  const entry = contract.receipt?.clauses[clause.id];

  if (entry?.exam === undefined) {
    return { kind: 'blocked', reason: 'not_examined' };
  }

  if (!entry.exam.passed || entry.settled_by === 'none') {
    return { kind: 'blocked', reason: 'exam_failed' };
  }

  return { kind: entry.settled_by };
}

/** Input of `readContractVerdicts`. `ids` are the clause ids to decide. */
type ReadContractVerdictsInput = { readonly contract: Contract; readonly ids: readonly string[]; readonly ports: Ports };

/** A clause and how it is decided. */
type Routed = { readonly clause: Clause; readonly route: Route };

/** Input of `readDiffText`. */
type ReadDiffTextInput = { readonly contract: Contract; readonly ports: Ports };

/** The diff a keeper of this contract is given, read only when a keeper may be asked. None without a base. */
async function readDiffText({ contract, ports }: ReadDiffTextInput): Promise<Option.Option<string>> {
  if (Option.isNone(ports.models)) {
    return Option.none();
  }

  return await ports.readDiff({ contract });
}

/** Input of `pickRoute`. */
type PickRouteInput = { readonly kind: Route['kind']; readonly routed: readonly Routed[] };

/** The clauses that take one route. */
function pickRoute({ kind, routed }: PickRouteInput): readonly Clause[] {
  return routed.filter((one) => one.route.kind === kind).map((one) => one.clause);
}

/** Input of `decideRouted`. */
type DecideRoutedInput = { readonly routed: readonly Routed[]; readonly work: ContractWork };

/** The verdict of every routed clause: blocked ones unverified, the others by their checks or by reading. */
async function decideRouted({ routed, work }: DecideRoutedInput): Promise<readonly Verdict[]> {
  const scriptClauses = pickRoute({ kind: 'script', routed });
  const readingClauses = pickRoute({ kind: 'reading', routed });
  const scripted = await decideByChecks({ clauses: scriptClauses, work });
  const read = await decideByReading({ clauses: readingClauses, work });

  const blocked = routed.flatMap(({ clause, route }): readonly Verdict[] => {
    if (route.kind !== 'blocked') {
      return [];
    }

    return [buildVerdict({ by: 'none', clause, reason: route.reason, state: 'unverified' })];
  });

  return [...blocked, ...scripted, ...read];
}

/**
 * The verdict of each listed clause, with the keeper's own events held. A clause whose receipt entry is missing or has
 * no settling exam is unverified, with no check run and no model called. Clauses settled by script run their checks,
 * and clauses settled by reading go to the keeper.
 */
export async function readContractVerdicts({ contract, ids, ports }: ReadContractVerdictsInput): Promise<Captured<readonly Verdict[]>> {
  const clauses = contract.clauses.filter((clause) => ids.includes(clause.id));
  const routed = clauses.map((clause): Routed => ({ clause, route: readRoute({ clause, contract }) }));
  const diff = await readDiffText({ contract, ports });
  const work = { contract, diff: Option.getOrNull(diff), ports };

  async function decideAll(): Promise<readonly Verdict[]> {
    return await decideRouted({ routed, work });
  }

  return await ports.capture({ run: decideAll });
}
