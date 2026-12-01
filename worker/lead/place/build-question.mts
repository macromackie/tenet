/** Builds the question the lead asks when a required sentence contradicts a clause the contract already has. */

import { Option } from 'effect';
import { type Clause, deriveQuestionId, type Question } from '../../protocol/index.mts';

/** Input of `buildQuestion`. `clause` is the clause the sentence contradicts. */
type BuildQuestionInput = {
  readonly clause: Clause;
  readonly path: Option.Option<string>;
  readonly reason: string;
  readonly sentence: string;
};

type BuildOptionsInput = Pick<BuildQuestionInput, 'clause' | 'sentence'>;

/** Sources that outrank a stated sentence's neighbors only by a person's decision. */
const HELD_SOURCES: ReadonlySet<string> = new Set(['pack', 'stated']);

/**
 * For a stated or pack clause, nothing was added: yes states the new sentence in its place, and no files the sentence
 * in the notes. For a derived or observed clause, the stated one was added beside it: yes drops the lower clause, and
 * no keeps both and notes that a person kept it.
 */
function buildOptions({ clause, sentence }: BuildOptionsInput): Question['options'] {
  if (HELD_SOURCES.has(clause.source.type)) {
    return [
      { effect: { do: 'state', sentence }, key: 'y', label: 'replace the clause with the required sentence' },
      { effect: { do: 'note', text: sentence }, key: 'n', label: 'keep the clause and file the sentence in the notes' },
    ];
  }

  const kept = `Kept "${clause.sentence}" beside the stated clause "${sentence}".`;

  return [
    { effect: { do: 'drop' }, key: 'y', label: `drop the ${clause.source.type} clause` },
    { effect: { do: 'note', text: kept }, key: 'n', label: 'keep both clauses' },
  ];
}

/** A `disagreement` question asked by the lead. Nothing changes until a person answers. */
export function buildQuestion({ clause, path, reason, sentence }: BuildQuestionInput): Question {
  const text = `The required sentence "${sentence}" contradicts the ${clause.source.type} clause "${clause.sentence}".`;
  const kind = 'disagreement';
  const id = deriveQuestionId({ clause: clause.id, kind, text });
  const options = buildOptions({ clause, sentence });
  const question: Question = { asked_by: 'lead', clause: clause.id, detail: reason, id, kind, line: clause.line, options, text };

  if (Option.isNone(path)) {
    return question;
  }

  return { ...question, path: path.value };
}
