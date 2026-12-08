/** The checks a keeper writes in `sharpen` or `maintain`: what a check may assume, and the decoder side of `CHECK_SCHEMA`. */
import { Schema } from 'effect';

/** A list of texts, such as a check's command or its files. */
export const Texts = Schema.Array(Schema.String);

const SubmittedCheck = Schema.Struct({ clause: Schema.String, files: Texts, run: Texts });

/** The checks of a submission, each a clause, its command and the files under `assets/` it needs. */
export const SubmittedChecks = Schema.Array(SubmittedCheck);

/** What a check may assume, told to a keeper wherever it writes or repairs a check: in sharpen and in maintain. */
export const CHECK_RULES = [
  '\nWhat a check may assume:',
  '- A check tests what the sentence says, not how the code is written today. It must still pass after any change that keeps the sentence true: a helper moved to a new file, a renamed local, another way to compute the same value.',
  '- Run the behavior on inputs where that is possible. Match source text only for what the sentence itself names.',
  "- Do not list today's files, imports or names as the only ones allowed, unless the sentence lists them.",
  '- Do not swap a value inside the code for a marker and then demand that the marker comes out, unless the sentence requires that path.',
  "- Prefer the project's own objects and test helpers to a stand-in you write. A stand-in you write breaks when the code calls something new.",
  '- Exit 1 only when the check saw the sentence broken. When the check cannot do its work (an import fails, a stand-in lacks something the code calls, an input is missing), exit 2: that reports an error, not a violation. In Python an uncaught exception exits 1, so catch it at the top and exit 2.',
  '- When no command can decide a clause without such a guess, submit no check for that clause: a reading decides it.',
].join('\n');
