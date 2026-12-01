/** Tests of the case writer: what its job sees, what it returns, and the jobs it refuses. */

import { strict as assert } from 'node:assert';
import { posix } from 'node:path';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import { ExaminerRefused } from '../../examiner/index.mts';
import {
  CHECK_PATH,
  CHECK_SECRET,
  EXAMINER_MODEL,
  GOVERNED,
  listMissing,
  readJob,
  RECEIPT_PATH,
  STANDARD_CASES,
  runWriteCases,
  type Turn,
} from './support/index.mts';

/** The keeper's check named by an absolute path on the host. */
const ABSOLUTE_CHECK_PATH = posix.join(posix.sep, 'home', 'someone', 'project', CHECK_PATH);

/** The one turn of a model that submits the standard cases at once. */
const SUBMIT_STANDARD: Turn = { arguments: { cases: STANDARD_CASES }, tool: 'submit_cases' };

/** Clause lead/the-examiner-writes-the-cases-for-a-clause-without-seeing-the (the job and what it returns). */
async function checkCasesReturned(): Promise<void> {
  const { agent, inspect, result } = await runWriteCases({ turns: [SUBMIT_STANDARD] });
  const { fields } = readJob({ agent });

  assert.deepEqual(fields, { conversation: 'examiner/refunds', fork: true, job: 'cases-a-refund-never-exceeds-its-charge', model: EXAMINER_MODEL, role: 'examiner' });
  assert.deepEqual(result, {
    cases: [
      { edits: [], expected: 'holds', kind: 'good', name: 'as-is', why: 'The code as it is caps every refund.' },
      {
        edits: [{ find: 'Math.floor(cents)', path: 'src/refunds.ts', replace: 'Math.ceil(cents)' }],
        expected: 'violated',
        kind: 'bug',
        name: 'ceil-instead-of-floor',
        why: 'Rounding up lets a refund exceed its charge by one cent.',
      },
      {
        edits: [{ find: 'return Math.min(requested, charge);', path: 'src/refunds.ts', replace: 'if (requested > charge) {\n    return charge;\n  }\n  return requested;' }],
        expected: 'holds',
        kind: 'rewrite',
        name: 'cap-as-branch',
        why: 'The same cap written as a branch keeps every refund within its charge.',
      },
    ],
    clause: 'a-refund-never-exceeds-its-charge',
    schema: 'tenet.cases/1',
  });
  assert.equal(inspect.cases.length, 3);
}

/** Clause lead/the-examiner-writes-the-cases-for-a-clause-without-seeing-the (the prompt). */
async function checkPromptShowsClauseNotChecks(): Promise<void> {
  const { agent } = await runWriteCases({ turns: [SUBMIT_STANDARD] });
  const { prompt } = readJob({ agent });
  const shown = ['A refund never exceeds its charge.', 'A refund is capped at the charge it refunds.', `- ${GOVERNED}`, '# Refunds'];
  const hidden = [CHECK_SECRET, 'receipt.json', 'refund-cap.test.mjs'];
  const missing = listMissing({ expected: shown, text: prompt });
  const leaked = hidden.filter((text) => prompt.includes(text));

  assert.deepEqual(missing, []);
  assert.deepEqual(leaked, []);
}

/** Clause gate/an-exam-has-at-least-one-case-that-must-hold-one-bug-that-must (two sorts of rewrite, and a file an edit adds). */
async function checkPromptAsksTwoSortsOfRewrite(): Promise<void> {
  const { agent } = await runWriteCases({ turns: [SUBMIT_STANDARD] });
  const { prompt } = readJob({ agent });

  const asked = [
    'Write two sorts of rewrite when the governed code allows both',
    '- in place: reshape the code where it is.',
    '- moved: move the code or reach the same value another way.',
    'pull a helper into a new governed file and import it',
    'take a value from an argument that always equals the field the code reads today',
    'replace a call by its body',
    'An empty `find` adds a new file',
    'Governs globs, relative to the scope packages/billing: src/**',
  ];

  const missing = listMissing({ expected: asked, text: prompt });

  assert.deepEqual(missing, []);
}

/** Clause lead/the-examiner-writes-the-cases-for-a-clause-without-seeing-the (the read tool). */
async function checkChecksRefused(): Promise<void> {
  const hidden = [
    CHECK_PATH,
    `./${CHECK_PATH}`,
    ABSOLUTE_CHECK_PATH,
    'packages/billing/.contracts/refunds/assets/checks',
    'packages/billing/src/../.contracts/refunds/assets/checks/refund-cap.test.mjs',
    'PACKAGES/billing/.contracts/refunds/Assets/Checks/refund-cap.test.mjs',
    RECEIPT_PATH,
  ];

  const reads: readonly Turn[] = [...hidden, GOVERNED].map((path) => ({ arguments: { path }, tool: 'read' }));
  const { agent, read, result } = await runWriteCases({ turns: [...reads, SUBMIT_STANDARD] });
  const errors = agent.replies.map((reply) => Option.isSome(reply.error));
  const expected = [...hidden.map(() => true), false, false];

  assert.deepEqual(errors, expected);
  assert.deepEqual(read.paths, [GOVERNED]);
  assert.ok('cases' in result);
}

/** Clause gate/the-examiner-model-is-never-the-keeper-s-model ("cases that ship with a pack ... need no examiner"). */
async function checkPackRefused(): Promise<void> {
  const running = runWriteCases({ pack: 'typescript@1', turns: [SUBMIT_STANDARD] });

  await assert.rejects(running, ExaminerRefused);
}

/**
 * Clause packs/a-synced-contract-md-that-was-edited-by-hand-is-never-replaced-and-its (a pack contract the project
 * edited is its own, so its cases are written like any other contract's).
 */
async function checkEditedPackWritten(): Promise<void> {
  const { result } = await runWriteCases({ isEdited: true, pack: 'typescript@1', turns: [SUBMIT_STANDARD] });

  assert.ok('cases' in result);
}

/** Clause gate/the-examiner-model-is-never-the-keeper-s-model. */
async function checkSelfGradingRefused(): Promise<void> {
  const running = runWriteCases({ examiner: 'keeper/small', turns: [SUBMIT_STANDARD] });

  await assert.rejects(running, ExaminerRefused);
}

/** A job that ends without a submission returns its failure. */
async function checkNoSubmission(): Promise<void> {
  const turns: readonly Turn[] = [{ arguments: { path: GOVERNED }, tool: 'read' }];
  const { result } = await runWriteCases({ turns });

  assert.equal('kind' in result && result.kind, 'no_submission');
}

/** A provider failure of the runtime is returned as it is. */
async function checkProviderFailure(): Promise<void> {
  const failure = { kind: 'provider', message: 'the provider refused the request' } as const;
  const { result } = await runWriteCases({ failure, turns: [SUBMIT_STANDARD] });

  assert.deepEqual(result, failure);
}

void describe('examiner case writer', () => {
  void it('returns the submitted cases as a cases file with scope paths and expected answers', async () => await checkCasesReturned());
  void it('shows the clause, prose, document and governed files, and never a check or the receipt', async () => await checkPromptShowsClauseNotChecks());
  void it('asks for a rewrite in place and a rewrite that moves code, and says how to add a file', async () => await checkPromptAsksTwoSortsOfRewrite());
  void it('refuses every read of the checks folder or the receipt', async () => await checkChecksRefused());
  void it('refuses an unedited pack contract, which ships its cases', async () => await checkPackRefused());
  void it('writes the cases of an edited pack contract', async () => await checkEditedPackWritten());
  void it('refuses an examiner that is the keeper model', async () => await checkSelfGradingRefused());
  void it('returns no_submission when the model never submits', async () => await checkNoSubmission());
  void it('returns a provider failure unchanged', async () => await checkProviderFailure());
});
