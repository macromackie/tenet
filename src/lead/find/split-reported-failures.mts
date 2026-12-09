/** A keeper's report that a clause fails on today's code, taken out of its events as a candidate bug. */
import { Option } from 'effect';
import type { Contract, Event, Finding, Question } from '../../protocol/index.mts';
import type { FoundCandidate } from './types.mts';

/** The question kinds a keeper raises when its reading flags a clause failing or disputed on today's code. */
const FAILURE_KINDS: ReadonlySet<Question['kind']> = new Set(['behavior_change', 'disagreement', 'failing_derived', 'unclear_bug']);

/** Input of `splitReportedFailures`. `events` are what the contract's keeper emitted while it worked. */
type SplitReportedFailuresInput = { readonly contract: Contract; readonly events: readonly Event[] };

/** The candidates the keeper reported, and every other event, in order. */
type SplitReports = { readonly candidates: readonly FoundCandidate[]; readonly events: readonly Event[] };

type ReadReportedInput = { readonly contract: Contract; readonly event: Event };

type ReadFindingsInput = { readonly question: Question };

/** The place the question names, as a finding, when it names a file and a line. */
function readFindings({ question }: ReadFindingsInput): readonly Finding[] {
  if (question.path === undefined || question.line === undefined) {
    return [];
  }

  return [{ label: question.text, line: question.line, path: question.path }];
}

/** The candidate of a question that reports one of the contract's clauses failing, or none for any other event. */
function readReported({ contract, event }: ReadReportedInput): Option.Option<FoundCandidate> {
  if (event.event !== 'question' || event.contract !== contract.name || !FAILURE_KINDS.has(event.question.kind)) {
    return Option.none();
  }

  const { question } = event;
  const named = contract.clauses.find((each) => each.id === question.clause);
  const clause = Option.fromUndefinedOr(named);
  const why = [question.text, question.detail ?? ''].join(' ').trim();
  const findings = readFindings({ question });

  return Option.map(clause, (found) => ({ clause: found, contract, failures: [{ by: 'reading', why }], findings, input: Option.none(), source: 'reading' }));
}

/**
 * In an `improve` round a clause that fails on today's code is a candidate bug for the second reader, never a question
 * of its own. So a keeper's `failing_derived` or `behavior_change` question about one of its clauses becomes a
 * candidate from `reading`, with the question as its evidence, and leaves the events.
 */
export function splitReportedFailures({ contract, events }: SplitReportedFailuresInput): SplitReports {
  const read = events.map((event) => ({ event, found: readReported({ contract, event }) }));
  const candidates = read.flatMap((entry) => Option.toArray(entry.found));
  const rest = read.filter((entry) => Option.isNone(entry.found)).map((entry) => entry.event);

  return { candidates, events: rest };
}
