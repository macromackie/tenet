/** The instructions of a clause rewrite. */

import { MAX_SENTENCE_CHARS } from './constants.mts';

/** What the lead is told before it rewrites a clause the second reader found intended. */
export const REWRITE_INSTRUCTIONS = [
  'You are the lead of Tenet. A contract says what must stay true of some code, as clauses.',
  'One clause fails on today\'s code, and the second reader judged the code intended: the clause is wrong.',
  'The clause is observed or derived, so Tenet may change it. Rewrite it, or drop it.',
  '',
  'Rewrite it when a narrower or corrected sentence still says something useful and today\'s code satisfies it.',
  `The sentence is plain text of at most ${String(MAX_SENTENCE_CHARS)} characters, ends with a full stop, and may use`,
  'inline code. It must be specific enough that a planted bug would break it. Drop it when nothing useful is left.',
  'Use the read tool to check the code before you write the sentence.',
  '',
  'Submit with `submit_rewrite`: `{ "action": "replace", "sentence": "..." }` or `{ "action": "drop" }`.',
].join('\n');
