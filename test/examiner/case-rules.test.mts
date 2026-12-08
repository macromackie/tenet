/** Tests of the rules a submission of cases must meet before the case writer accepts it. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import {
  AS_IS_CASE,
  BRANCH_REWRITE_CASE,
  CEIL_BUG_CASE,
  GOVERNED,
  runWriteCases,
  SCOPE,
  STANDARD_CASES,
  type SubmittedCase,
  type ToolReply,
  type Turn,
} from './support/index.mts';

type BuildSubmitInput = { readonly cases: readonly SubmittedCase[] };

type ReadFirstErrorInput = { readonly replies: readonly ToolReply[] };

type CheckRetriedInput = { readonly first: readonly SubmittedCase[]; readonly statuses?: Readonly<Record<string, 'stale' | 'unchanged'>> };

/** The model's call of `submit_cases` with these cases. */
function buildSubmit({ cases }: BuildSubmitInput): Turn {
  return { arguments: { cases }, tool: 'submit_cases' };
}

/** The error the model saw on its first call. */
function readFirstError({ replies }: ReadFirstErrorInput): string {
  const [first] = replies;
  const reply = Option.fromUndefinedOr(first);
  const error = Option.flatMap(reply, (seen) => seen.error);

  return Option.getOrElse(error, () => '');
}

/** The first submission is refused with a message, the second is accepted, and the job returns the second's cases. */
async function checkRetried({ first, statuses = {} }: CheckRetriedInput): Promise<string> {
  const firstTry = buildSubmit({ cases: first });
  const secondTry = buildSubmit({ cases: STANDARD_CASES });
  const { agent, result } = await runWriteCases({ statuses, turns: [firstTry, secondTry] });

  assert.ok('cases' in result);

  const names = result.cases.map((exam) => exam.name);

  assert.equal(agent.replies.length, 2);
  assert.deepEqual(names, ['as-is', 'ceil-instead-of-floor', 'cap-as-branch']);

  return readFirstError({ replies: agent.replies });
}

/** Clause gate/an-exam-has-at-least-one-case-that-must-hold-one-bug-that-must and lead/the-examiner-writes-the-cases-for-a-clause-without-seeing-the. */
async function checkMissingKindRetried(): Promise<void> {
  const fix: SubmittedCase = { edits: [], kind: 'fix', name: 'as-is', why: 'The code as it is caps every refund.' };
  const bugAsIs: SubmittedCase = { edits: [], kind: 'bug', name: 'present-bug', why: 'The cap is missing today.' };
  const error = await checkRetried({ first: [fix, bugAsIs, CEIL_BUG_CASE] });

  assert.match(error, /add a rewrite case/v);
  assert.doesNotMatch(error, /must hold|add a bug/v);
}

/** Clause gate/an-exam-has-at-least-one-case-that-must-hold-one-bug-that-must (each needed kind). */
async function checkEveryMissingKindNamed(): Promise<void> {
  const extra = { ...BRANCH_REWRITE_CASE, name: 'other-rewrite' };
  const error = await checkRetried({ first: [BRANCH_REWRITE_CASE, extra, extra] });

  assert.match(error, /add a case that must hold/v);
  assert.match(error, /add a bug case/v);
}

/** Clause gate/the-gate-applies-a-case-to-a-copy-of-the-project-and-never ("an edit that does not apply marks the case stale"). */
async function checkStaleRetried(): Promise<void> {
  const stale: SubmittedCase = {
    edits: [{ find: 'Math.round(cents)', path: GOVERNED, replace: 'Math.ceil(cents)' }],
    kind: 'bug',
    name: 'round-up',
    why: 'Rounding up lets a refund exceed its charge.',
  };

  const error = await checkRetried({ first: [...STANDARD_CASES, stale], statuses: { 'round-up': 'stale' } });

  assert.match(error, /case "round-up": its edits do not apply/v);
}

/** Clause gate/a-rewrite-case-must-pass-the-fixed-suite-when-one-is-configured ("rejects a bug case whose edits leave the file unchanged"). */
async function checkUnchangedBugRetried(): Promise<void> {
  const noop: SubmittedCase = {
    edits: [{ find: 'Math.floor(cents);', path: GOVERNED, replace: 'Math.floor(cents);\n' }],
    kind: 'bug',
    name: 'trailing-newline',
    why: 'A formatter would undo this change.',
  };

  const error = await checkRetried({ first: [AS_IS_CASE, BRANCH_REWRITE_CASE, noop], statuses: { 'trailing-newline': 'unchanged' } });

  assert.match(error, /case "trailing-newline": its edits leave every file unchanged/v);
}

/** Clause contract-format/a-cases-file-lists-exam-cases-as-edits-to-the-governed-code-or. */
async function checkEditRulesRetried(): Promise<void> {
  const outside = { find: 'x', path: 'packages/billing/test/refunds.test.ts', replace: 'y' };

  const broken: readonly SubmittedCase[] = [
    { ...AS_IS_CASE, name: 'twice' },
    { edits: [outside], kind: 'bug', name: 'twice', why: 'It breaks the test. It also breaks the cap.' },
    { edits: [], kind: 'rewrite', name: 'empty-rewrite', why: 'Nothing changes.' },
  ];

  const error = await checkRetried({ first: broken });

  assert.match(error, /case name "twice" is used more than once/v);
  assert.match(error, /packages\/billing\/test\/refunds\.test\.ts is not a governed file/v);
  assert.match(error, /why must be one sentence/v);
  assert.match(error, /case "empty-rewrite": a rewrite needs at least one edit/v);
}

/** A new governed file next to the refunds, and the edits that move the cap into it. */
const CAP_PATH = `${SCOPE}/src/cap.ts`;

const MOVE_CAP = [
  { find: '', path: CAP_PATH, replace: 'export function cap(requested: number, charge: number): number {\n  return Math.min(requested, charge);\n}\n' },
  { find: 'cap(requested', path: CAP_PATH, replace: 'capAt(requested' },
  { find: 'export function refund', path: GOVERNED, replace: "import { capAt } from './cap.ts';\n\nexport function refund" },
  { find: 'Math.min(requested, charge)', path: GOVERNED, replace: 'capAt(requested, charge)' },
] as const;

/** Clause contract-format/a-cases-file-lists-exam-cases-as-edits-to-the-governed-code-or (an empty find adds a file). */
async function checkAddedFileAccepted(): Promise<void> {
  const moved: SubmittedCase = { edits: MOVE_CAP, kind: 'rewrite', name: 'cap-in-new-file', why: 'The cap moves into a new file and keeps its value.' };
  const turns = [buildSubmit({ cases: [...STANDARD_CASES, moved] })];
  const { agent, result } = await runWriteCases({ turns });
  const written = 'cases' in result && result.cases.at(-1);
  const error = readFirstError({ replies: agent.replies });
  const scoped = MOVE_CAP.map((edit) => ({ ...edit, path: edit.path.slice(SCOPE.length + 1) }));

  assert.equal(agent.replies.length, 1, error);
  assert.deepEqual(written, { edits: scoped, expected: 'holds', kind: 'rewrite', name: 'cap-in-new-file', why: moved.why });
}

/** Clause contract-format/a-cases-file-lists-exam-cases-as-edits-to-the-governed-code-or (what an added file may not be). */
async function checkBadAddsRetried(): Promise<void> {
  const adds = [GOVERNED, 'packages/other/src/cap.ts', `${SCOPE}/.contracts/refunds/assets/checks/new.mjs`];
  const edits = adds.map((path) => ({ find: '', path, replace: 'export {};\n' }));
  const bad: SubmittedCase = { edits, kind: 'rewrite', name: 'bad-adds', why: 'It adds files where none may be added.' };
  const error = await checkRetried({ first: [...STANDARD_CASES, bad] });

  assert.match(error, /case "bad-adds": packages\/billing\/src\/refunds\.ts already exists, so an empty find cannot add it; to change it, copy find text from it/v);
  assert.match(error, /case "bad-adds": packages\/other\/src\/cap\.ts lies outside the scope packages\/billing; add a file only under the scope/v);
  assert.match(error, /case "bad-adds": packages\/billing\/\.contracts\/refunds\/assets\/checks\/new\.mjs lies in a \.contracts folder, which Tenet owns; add only code/v);
}

/** Clause contract-format/a-cases-file-lists-exam-cases-as-edits-to-the-governed-code-or (an added file must match a `governs` glob). */
async function checkUngovernedAddRetried(): Promise<void> {
  const edits = [{ find: '', path: `${SCOPE}/docs/cap.ts`, replace: 'export {};\n' }];
  const bad: SubmittedCase = { edits, kind: 'rewrite', name: 'ungoverned-add', why: 'It adds a file that the contract does not govern.' };
  const error = await checkRetried({ first: [...STANDARD_CASES, bad] });

  assert.match(error, /case "ungoverned-add": packages\/billing\/docs\/cap\.ts matches no governs glob of the contract \(\["src\/\*\*"\]\); add a file only at a path that a governs glob matches/v);
}

/** The runtime refuses arguments that do not match the tool's JSON Schema, before the tool runs. */
async function checkSchemaRefused(): Promise<void> {
  const wrong = [{ ...AS_IS_CASE, kind: 'planted' }, { ...AS_IS_CASE, name: 'Not Kebab' }];
  const turns = [{ arguments: { cases: wrong }, tool: 'submit_cases' }];
  const { inspect, result } = await runWriteCases({ turns });

  assert.equal('kind' in result && result.kind, 'no_submission');
  assert.equal(inspect.cases.length, 0);
}

void describe('examiner case rules', () => {
  void it('rejects a submission without a rewrite and accepts the second try', async () => await checkMissingKindRetried());
  void it('names every missing kind', async () => await checkEveryMissingKindNamed());
  void it('rejects a stale case and accepts the second try', async () => await checkStaleRetried());
  void it('rejects a bug whose edits change nothing and accepts the second try', async () => await checkUnchangedBugRetried());
  void it('rejects repeated names, a two-sentence why, an ungoverned path and an empty rewrite', async () => await checkEditRulesRetried());
  void it('accepts a rewrite whose edits add a file and then edit it', async () => await checkAddedFileAccepted());
  void it('rejects an added file that exists, lies outside the scope or lies in a contract folder', async () => await checkBadAddsRetried());
  void it('rejects an added file that no governs glob matches', async () => await checkUngovernedAddRetried());
  void it('never runs the tool on arguments the schema refuses', async () => await checkSchemaRefused());
});
