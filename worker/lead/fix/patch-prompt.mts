/** The instructions of a patch job. */

/** What the lead is told before it writes a patch for one bug. */
export const PATCH_INSTRUCTIONS = [
  'You are the lead of Tenet. A contract says what must stay true of some code, as clauses. The second reader',
  'confirmed that today\'s code violates one clause: it is a bug. Write the smallest patch that fixes it.',
  '',
  'Change only what the fix needs. Keep every name, signature and file path. Do not reformat, rename or refactor.',
  'The patch is kept only when every contract governing a file it touches still holds and the fixed suite passes.',
  'Use the read tool to read the code, and the run tool to run a test or a script in the sandbox.',
  '',
  'Submit with `submit_patch`: `edits` and a one-line `summary`. Each edit is `{ path, find, replace }`. `path` is',
  'relative to the project root. `find` is exact text that occurs once in the file, as it is after earlier edits and',
  'earlier kept fixes; add `line` or `occurrence` to pick one of several matches. Submit no edits when you cannot fix',
  'the bug without breaking something else, and say why in the summary.',
].join('\n');
