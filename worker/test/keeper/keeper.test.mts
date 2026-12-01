/** Tests of the keepers through `createKeepers`, with the replay runtime, a fake sandbox and a fake tree opener. */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { CheckRun, Decision } from '../../protocol/index.mts';
import { openKeepers, readKeeper } from './support/index.mts';

const CLAUSE = 'an-empty-batch-returns-an-empty-result';
const OTHER = 'refunds-never-exceed-the-charge';

type ReadFailureKindInput = { readonly decisions: readonly Decision[] };

/** The kind of the failure a failed check attached to its first decision. */
function readFailureKind({ decisions }: ReadFailureKindInput): string {
  const [decision] = decisions;

  assert.ok(decision !== undefined && 'failure' in decision);

  const { failure } = decision;

  assert.ok(typeof failure === 'object' && failure !== null);
  assert.ok('kind' in failure && typeof failure.kind === 'string');

  return failure.kind;
}

const FAILING_CHECK: CheckRun = { clause: CLAUSE, exit: 1, findings: [], ms: 5, output: 'expected []', result: 'violated', run: ['sh', '{assets}/checks/empty.sh'] };

const FIX = { edits: [{ find: 'refund = 1', path: 'refunds.ts', replace: 'refund = 0' }], summary: 'return zero' };

const ANSWER_TURN = { calls: [{ arguments: { clauses: [], evidence: [], text: 'yes' }, tool: 'submit_answer' }] };

/**
 * Clauses: keepers/a-keeper-s-brief-is-its-contract-md-its-notes-md-and-the-state, keepers/a-keeper-has-five-tools-read-run-write-ask-and-raise.
 * The brief names all five tools, and an answer job gets every one but `write`, since an answer changes no file.
 */
async function checkBrief(): Promise<void> {
  const opened = await openKeepers({ contracts: ['refunds', 'billing'], recordings: [{ contract: 'refunds', job: 'answer', turns: [ANSWER_TURN] }] });
  const answer = await readKeeper({ name: 'refunds', opened }).answer({ from: 'person', question: 'Does it hold?' });
  const [job] = opened.readSeen().jobs;
  const parts = ['The refunds document text.', 'refunds notes.', `${CLAUSE}: not in the receipt yet`, 'Scope: src', '- refunds.ts', 'read, run, ask, raise'];

  await opened.close();
  assert.ok(job !== undefined);

  const names = job.tools.map((tool) => tool.name);
  const missing = parts.filter((part) => !job.instructions.includes(part));
  const seen = [answer, job.conversation, job.fork, job.role, names, missing, job.instructions.includes('billing')];

  assert.deepEqual(seen, [{ clauses: [], evidence: [], text: 'yes' }, 'keepers/refunds', true, 'keeper', ['read', 'run', 'ask', 'raise'], [], false]);
}

const DECISIONS = [
  {
    clause: CLAUSE,
    findings: [{ fix: FIX, label: 'returns undefined', line: 1, path: 'src/refunds.ts' }, { label: 'not governed', line: 3, path: 'src/other.ts' }],
    state: 'violated',
    why: 'An empty batch returns undefined.',
  },
  { clause: OTHER, findings: [{ fix: FIX, label: 'no failing check', line: 1, path: 'src/refunds.ts' }], state: 'holds', why: 'Capped.' },
];

const CHECK_TURNS = [{ calls: [{ arguments: { decisions: DECISIONS }, tool: 'submit_check' }] }];

/** Clause: keepers/a-keeper-that-explains-a-failing-check-reports-a-span-what-was (a fix that passes is kept). */
async function checkPassingFixKept(): Promise<void> {
  const opened = await openKeepers({ contracts: ['refunds'], recordings: [{ contract: 'refunds', job: 'check', turns: CHECK_TURNS }] });
  const job = { clauses: [CLAUSE, OTHER], diff: null, failures: [FAILING_CHECK], tree: { root: opened.root } };
  const kept = await readKeeper({ name: 'refunds', opened }).check(job);
  const { opened: trees, sandbox } = opened.readSeen();
  const [rerun] = sandbox;

  await opened.close();

  const script = rerun?.argv[1]?.endsWith('contracts/refunds/assets/checks/empty.sh');

  assert.deepEqual(kept[0]?.findings, [{ fix: FIX, label: 'returns undefined', line: 1, path: 'src/refunds.ts' }]);
  assert.deepEqual(kept[1]?.findings, [{ label: 'no failing check', line: 1, path: 'src/refunds.ts' }]);
  assert.deepEqual([sandbox.length, rerun?.edits, trees, script], [1, FIX.edits, [opened.root, 'closed'], true]);
}

/** Clause: keepers/a-keeper-that-explains-a-failing-check-reports-a-span-what-was (a fix that still fails is dropped). */
async function checkFailingFixDropped(): Promise<void> {
  const sandboxAnswer = { ended: 'exit', exit: 1, ms: 1, output: 'still fails', truncated: false } as const;
  const opened = await openKeepers({ contracts: ['refunds'], recordings: [{ contract: 'refunds', job: 'check', turns: CHECK_TURNS }], sandboxAnswer });
  const job = { clauses: [CLAUSE, OTHER], diff: null, failures: [FAILING_CHECK], tree: { root: opened.root } };
  const dropped = await readKeeper({ name: 'refunds', opened }).check(job);

  await opened.close();
  assert.deepEqual(dropped[0]?.findings, [{ label: 'returns undefined', line: 1, path: 'src/refunds.ts' }]);
}

/** Clause: keepers/a-keeper-does-four-jobs-check-answer-sharpen-and-maintain-and (a check without a valid submission). */
async function checkFailedCheckIsUnverified(): Promise<void> {
  const partial = [{ calls: [{ arguments: { decisions: [{ clause: CLAUSE, findings: [], state: 'holds', why: 'ok' }] }, tool: 'submit_check' }] }];
  const opened = await openKeepers({ contracts: ['refunds'], recordings: [{ contract: 'refunds', job: 'check', turns: partial }] });
  const decisions = await readKeeper({ name: 'refunds', opened }).check({ clauses: [CLAUSE, OTHER], diff: null, failures: [], tree: { root: opened.root } });
  const kind = readFailureKind({ decisions });
  const states = decisions.map((decision) => decision.state);

  await opened.close();
  assert.deepEqual([states, kind], [['unverified', 'unverified'], 'replay_missing']);
}

/** Clause: keepers/a-keeper-does-four-jobs-check-answer-sharpen-and-maintain-and (no model gives no_model). */
async function checkNoModelReason(): Promise<void> {
  const opened = await openKeepers({ contracts: ['refunds'], isModeled: false, recordings: [] });
  const decisions = await readKeeper({ name: 'refunds', opened }).check({ clauses: [CLAUSE], diff: null, failures: [], tree: { root: opened.root } });
  const kind = readFailureKind({ decisions });

  await opened.close();
  assert.equal(kind, 'no_model');
}

/** Clauses: keepers/a-keeper-that-was-asked-by-another-keeper-cannot-ask-a-third, keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit. */
async function checkOneHop(): Promise<void> {
  const ask = { arguments: { contract: 'billing', question: 'Do you round refunds?' }, tool: 'ask' };
  const submit = { arguments: { decisions: [{ clause: CLAUSE, findings: [], state: 'holds', why: 'Billing rounds them.' }] }, tool: 'submit_check' };
  const recordings = [{ contract: 'refunds', job: 'check', turns: [{ calls: [ask] }, { calls: [submit] }] }, { contract: 'billing', job: 'answer', turns: [ANSWER_TURN] }];
  const opened = await openKeepers({ contracts: ['refunds', 'billing', 'ledger'], maxJobs: 1, recordings });
  const result = await readKeeper({ name: 'refunds', opened }).check({ clauses: [CLAUSE], diff: null, failures: [], tree: { root: opened.root } });
  const tools = opened.readSeen().jobs.map((job) => [job.conversation, job.tools.map((tool) => tool.name)]);

  await opened.close();
  assert.equal(result[0]?.state, 'holds');
  assert.deepEqual(tools, [['keepers/refunds', ['read', 'run', 'ask', 'raise']], ['keepers/billing', ['read', 'run', 'raise']]]);
}

const WRITES = [
  { content: 'x', path: 'receipt.json' },
  { content: 'x', path: 'checks/../cases/a.json' },
  { content: 'x', path: '../../billing/assets/notes.md' },
  { content: 'x'.repeat(16_384), path: 'notes.md' },
  { content: '## Learned\n\nshort\n', path: 'notes.md' },
  { content: '#!/bin/sh\nexit 0\n', path: 'checks/empty.sh' },
];

const CHECKS = [{ clause: CLAUSE, files: ['checks/empty.sh'], run: ['sh', '{assets}/checks/empty.sh'] }];

const SUBMIT_CHECKS = { calls: [{ arguments: { checks: CHECKS }, tool: 'submit_checks' }] };

/** A submission before any file exists, each write, then the submission again. */
const SHARPEN_TURNS = [SUBMIT_CHECKS, ...WRITES.map((write) => ({ calls: [{ arguments: write, tool: 'write' }] })), SUBMIT_CHECKS];

/** A failure from the gate: the case's kind and name and the answers given, and nothing of the case's text. */
const FEEDBACK = [{ case: 'empty-batch', clause: CLAUSE, got: ['holds', 'holds', 'holds'], kind: 'bug' }] as const;

/**
 * Clauses: keepers/a-keeper-writes-only-under-assets-checks-and-assets-notes-md-of,
 * keepers/what-a-keeper-should-remember-goes-into-notes-md-which-is, gate/a-keeper-never-sees-the-cases-of-an-exam.
 */
async function checkWriteAndSharpen(): Promise<void> {
  const opened = await openKeepers({ contracts: ['refunds'], recordings: [{ contract: 'refunds', job: 'sharpen', turns: SHARPEN_TURNS }] });
  const sharpened = await readKeeper({ name: 'refunds', opened }).sharpen({ clauses: [CLAUSE], feedback: FEEDBACK });
  const file = join(opened.root, 'contracts/refunds/assets/notes.md');
  const notes = await readFile(file, 'utf-8');
  const wrote = [{ event: 'wrote', path: 'contracts/refunds/assets/notes.md' }, { event: 'wrote', path: 'contracts/refunds/assets/checks/empty.sh' }];
  const { events, jobs } = opened.readSeen();
  const message = jobs[0]?.message ?? '';
  const told = message.includes(`${CLAUSE}, bug case empty-batch: answered holds, holds, holds`);

  await opened.close();
  assert.deepEqual([sharpened, events, notes, told], [CHECKS, wrote, '## Learned\n\nshort\n', true]);
}

/** A repaired check's failure on the code as it is, with why it failed there. */
const AS_IS_FEEDBACK = [{ case: 'as-is', clause: CLAUSE, got: ['unverified'], kind: 'good', why: 'cannot load the module' }] as const;

/** Clause gate/a-keeper-never-sees-the-cases-of-an-exam: why a check failed on the code as it is follows the answers. */
async function checkSharpenWhy(): Promise<void> {
  const opened = await openKeepers({ contracts: ['refunds'], recordings: [{ contract: 'refunds', job: 'sharpen', turns: SHARPEN_TURNS }] });

  await readKeeper({ name: 'refunds', opened }).sharpen({ clauses: [CLAUSE], feedback: AS_IS_FEEDBACK });

  const message = opened.readSeen().jobs[0]?.message ?? '';
  const told = message.includes(`- ${CLAUSE}, good case as-is: answered unverified. Why: cannot load the module`);

  await opened.close();
  assert.ok(told);
}

/** Clauses: keepers/every-contract-has-exactly-one-keeper, keepers/a-keeper-does-four-jobs-check-answer-sharpen-and-maintain-and. */
async function checkMaintain(): Promise<void> {
  const turns = [{ calls: [{ arguments: { checks: [], governs: ['lib/refunds.ts'], notes: false }, tool: 'submit_maintenance' }] }];
  const opened = await openKeepers({ contracts: ['refunds', 'billing'], recordings: [{ contract: 'billing', job: 'maintain', turns }] });
  const maintained = await readKeeper({ name: 'billing', opened }).maintain({ diff: 'rename src to lib', reason: 'code_moved' });

  const names = [...opened.keepers.keys()];
  const told = opened.readSeen().jobs[0]?.message.includes('The code moved.');

  await opened.close();
  assert.deepEqual([names, maintained, told], [['refunds', 'billing'], { checks: [], governs: ['lib/refunds.ts'], notes: false }, true]);
}

void describe('keepers', () => {
  void it('brief the keeper with its own contract, notes, clause states, scope and five tools only', async () => await checkBrief());
  void it('keep a fix when the failing check passes with it, and drop a span outside governed files', async () => await checkPassingFixKept());
  void it('drop a fix when the failing check still fails with it', async () => await checkFailingFixDropped());
  void it('leave every asked clause unverified, with the failure, when a check has no valid submission', async () => await checkFailedCheckIsUnverified());
  void it('report no_model when there is no model', async () => await checkNoModelReason());
  void it('give no ask tool to a keeper asked by a keeper, and take no limiter slot for its answer', async () => await checkOneHop());
  void it('write only checks and notes.md under 16 KiB, and reject checks whose files are missing', async () => await checkWriteAndSharpen());
  void it('tell a sharpening keeper why its check failed on the code as it is', async () => await checkSharpenWhy());
  void it('appoint one keeper per contract, and return what maintain updated', async () => await checkMaintain());
});
