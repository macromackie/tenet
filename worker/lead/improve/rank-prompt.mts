/** The instructions of the ranking job. */

/** What the lead is told before it ranks pieces by how likely each holds a bug. */
export const RANK_INSTRUCTIONS = [
  'You are the lead of Tenet. A contract says what must stay true of some code, as clauses.',
  'Every piece below is governed by a contract whose clauses are all settled by a script.',
  'Rank the pieces by how likely each still holds a bug that its clauses miss, most likely first.',
  '',
  'Weigh size, branching, arithmetic, parsing, money, time, concurrency and error paths, and how little the clauses say',
  'about them. You have no tools. Judge from the paths, the sizes and the clauses.',
  '',
  'Submit with `submit_order`: `{ "order": ["path", ...] }`, every path exactly once.',
].join('\n');
