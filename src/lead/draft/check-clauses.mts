/** Checks the clauses of a drafted contract: their sentences, their sources, their number and their ids. */

import { Option } from 'effect';
import { deriveClauseId, type DraftClause } from '../../protocol/index.mts';
import { listIf } from '../survey/index.mts';
import { checkSentence } from './check-sentence.mts';
import { MAX_CLAUSES } from './constants.mts';
import type { SubmittedClause } from './types.mts';

/** Input of `checkClauses`. `required` is the stated clause a person gave, when there is one. */
type CheckClausesInput = {
  readonly clauses: readonly SubmittedClause[];
  readonly required: Option.Option<DraftClause>;
};

type CheckSourceInput = { readonly clause: SubmittedClause; readonly label: string };

const LINE_BREAK = /[\r\n]/v;
const TOP_HEADING = /^#{1,2}(?:\s|$)/mv;
const DRAFTED_SOURCES: ReadonlySet<string> = new Set(['derived', 'observed']);

const STATED_REFUSAL = `is marked stated, but the lead never writes a stated clause: only a person states one. Mark it \
derived and name the evidence in from, or mark it observed`;

function checkSource({ clause, label }: CheckSourceInput): readonly string[] {
  const { from, prose, source } = clause;
  const hasFrom = from.trim() !== '';
  const isUnknown = source !== 'stated' && !DRAFTED_SOURCES.has(source);
  const hasBrokenFrom = LINE_BREAK.test(from);
  const hasHeading = TOP_HEADING.test(prose);

  return [
    ...listIf({ isProblem: source === 'stated', problem: `${label} ${STATED_REFUSAL}` }),
    ...listIf({ isProblem: isUnknown, problem: `${label} has source ${source}: use derived or observed` }),
    ...listIf({ isProblem: source === 'derived' && !hasFrom, problem: `${label} is derived, so name its evidence in from` }),
    ...listIf({ isProblem: source === 'observed' && hasFrom, problem: `${label} is observed, so from must be empty, or mark it derived` }),
    ...listIf({ isProblem: hasBrokenFrom, problem: `${label} has a from of more than one line` }),
    ...listIf({ isProblem: hasHeading, problem: `${label} has a heading of level one or two in its prose` }),
  ];
}

/** Input of `checkIds`: the clauses and the required ones, as for `checkClauses`. */
type CheckIdsInput = CheckClausesInput;

/** Every id is unique, including the id of the required clause. */
function checkIds({ clauses, required }: CheckIdsInput): readonly string[] {
  const requiredSentences = Option.toArray(required).map((clause) => clause.sentence);
  const draftedSentences = clauses.map((clause) => clause.sentence);
  const sentences = [...requiredSentences, ...draftedSentences];
  const sentencesById = Map.groupBy(sentences, (sentence) => deriveClauseId({ sentence }));

  return [...sentencesById].flatMap(([id, same]) => {
    const count = String(same.length);

    return listIf({ isProblem: same.length > 1, problem: `${count} clauses have the id ${id}: say each thing once, in different words` });
  });
}

/** Returns every problem of the clauses, or none. */
export function checkClauses({ clauses, required }: CheckClausesInput): readonly string[] {
  const total = clauses.length + Option.toArray(required).length;

  const each = [...clauses.entries()].flatMap(([index, clause]) => {
    const label = `clause ${String(index + 1)} "${clause.sentence}"`;
    const sentence = checkSentence({ label, sentence: clause.sentence });
    const source = checkSource({ clause, label });

    return [...sentence, ...source];
  });

  const ids = checkIds({ clauses, required });
  const most = String(MAX_CLAUSES);

  return [
    ...listIf({ isProblem: total === 0, problem: 'a contract needs at least one clause' }),
    ...listIf({ isProblem: total > MAX_CLAUSES, problem: `write at most ${most} clauses, keeping the ones that matter most` }),
    ...each,
    ...ids,
  ];
}
