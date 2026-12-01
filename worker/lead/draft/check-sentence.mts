/** Checks that a clause sentence has the form every clause sentence has. */

import { deriveClauseId } from '../../protocol/index.mts';
import { listIf } from '../survey/index.mts';
import { MAX_SENTENCE_CHARS } from './constants.mts';

/** Input of `checkSentence`. `label` names the sentence in each problem. */
type CheckSentenceInput = { readonly label: string; readonly sentence: string };

const LINE_BREAK = /[\r\n]/v;

/** One line of at most 200 characters, ending with a full stop, with no padding, no leading # and a non-empty id. */
export function checkSentence({ label, sentence }: CheckSentenceInput): readonly string[] {
  const id = deriveClauseId({ sentence });
  const isLong = sentence.length > MAX_SENTENCE_CHARS;
  const hasNoStop = !sentence.endsWith('.');
  const hasBreak = LINE_BREAK.test(sentence);
  const isPadded = sentence.trim() !== sentence;
  const isHeading = sentence.startsWith('#');

  return [
    ...listIf({ isProblem: isLong, problem: `${label} is longer than 200 characters` }),
    ...listIf({ isProblem: hasNoStop, problem: `${label} must end with a full stop` }),
    ...listIf({ isProblem: hasBreak, problem: `${label} must be one line` }),
    ...listIf({ isProblem: isPadded, problem: `${label} has spaces at its start or end` }),
    ...listIf({ isProblem: isHeading, problem: `${label} must not start with #` }),
    ...listIf({ isProblem: id === '', problem: `${label} has no letters or digits` }),
  ];
}
