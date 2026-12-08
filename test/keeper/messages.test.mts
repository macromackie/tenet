/** What a keeper is told when it writes, repairs or explains a check. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { CheckRun } from 'tenet/protocol';
import { type KeeperRecording, type OpenedKeepers, openKeepers } from './support/index.mts';

const CLAUSE = 'an-empty-batch-returns-an-empty-result';

/** The sentences every message that asks for a check must hold: what a check may assume. */
const CHECK_RULES = [
  'A check tests what the sentence says, not how the code is written today.',
  'a helper moved to a new file, a renamed local, another way to compute the same value',
  'Match source text only for what the sentence itself names.',
  "Do not list today's files, imports or names as the only ones allowed, unless the sentence lists them.",
  'Do not swap a value inside the code for a marker and then demand that the marker comes out, unless the sentence requires that path.',
  "Prefer the project's own objects and test helpers to a stand-in you write.",
  'Exit 1 only when the check saw the sentence broken.',
  'exit 2: that reports an error, not a violation.',
  'In Python an uncaught exception exits 1, so catch it at the top and exit 2.',
  'submit no check for that clause: a reading decides it.',
];

/** The sentences the message of a check job with a failing check must hold. */
const EXPLAIN_RULES = [
  'decide whether the code breaks the sentence or the check is at fault',
  'When the code breaks the sentence, submit violated with a span and, only if you can, a fix.',
  'When the check is at fault, submit unverified and say in your one sentence what is wrong with the check',
  'When you cannot tell, submit violated.',
];

const FAILING_CHECK: CheckRun = { clause: CLAUSE, exit: 1, findings: [], ms: 5, output: 'AttributeError', result: 'violated', run: ['python3', '{assets}/checks/empty.py'] };

/** The opened keepers a job starts on. */
type StartJobInput = OpenedKeepers;

/** Input of `startSharpen`. */
type StartSharpenInput = StartJobInput;

/** Input of `startMaintain`. */
type StartMaintainInput = StartJobInput;

/** Input of `startExplain`. */
type StartExplainInput = StartJobInput;

/** Input of `startReading`. */
type StartReadingInput = StartJobInput;

/** Starts one job on the opened keepers. */
type StartJob = (opened: StartJobInput) => Promise<unknown>;

/** Input of `readMessage`. */
type ReadMessageInput = { readonly recording: KeeperRecording; readonly start: StartJob };

/** Runs one recorded keeper job and returns the message it was given. */
async function readMessage({ recording, start }: ReadMessageInput): Promise<string> {
  const opened = await openKeepers({ contracts: ['refunds'], recordings: [recording] });

  await start(opened);
  await opened.close();

  return opened.readSeen().jobs[0]?.message ?? '';
}

/** Input of `listMissing`. */
type ListMissingInput = { readonly message: string; readonly parts: readonly string[] };

function listMissing({ message, parts }: ListMissingInput): readonly string[] {
  return parts.filter((part) => !message.includes(part));
}

const SHARPEN = { contract: 'refunds', job: 'sharpen', turns: [{ calls: [{ arguments: { checks: [] }, tool: 'submit_checks' }] }] };
const MAINTAIN = { contract: 'refunds', job: 'maintain', turns: [{ calls: [{ arguments: { checks: [], notes: false }, tool: 'submit_maintenance' }] }] };
const SUBMIT_CHECK = { arguments: { decisions: [{ clause: CLAUSE, findings: [], state: 'unverified', why: 'The stand-in lacks a method.' }] }, tool: 'submit_check' };
const CHECK = { contract: 'refunds', job: 'check', turns: [{ calls: [SUBMIT_CHECK] }] };

const REVISION_HINT = 'Inspect any existing check under checks/ with read before revising or replacing it so you fix what failed.';

async function startSharpen({ keepers }: StartSharpenInput): Promise<unknown> {
  return await keepers.get('refunds')?.sharpen({ clauses: [CLAUSE], feedback: [] });
}

async function startSharpenWithFeedback({ keepers }: StartSharpenInput): Promise<unknown> {
  return await keepers.get('refunds')?.sharpen({
    clauses: [CLAUSE],
    feedback: [{ case: 'padded', clause: CLAUSE, got: ['violated', 'violated', 'violated'], kind: 'rewrite' }],
  });
}

async function startMaintain({ keepers }: StartMaintainInput): Promise<unknown> {
  return await keepers.get('refunds')?.maintain({ diff: null, reason: 'code_moved' });
}

async function startExplain({ keepers, root }: StartExplainInput): Promise<unknown> {
  return await keepers.get('refunds')?.check({ clauses: [CLAUSE], diff: null, failures: [FAILING_CHECK], tree: { root } });
}

async function startReading({ keepers, root }: StartReadingInput): Promise<unknown> {
  return await keepers.get('refunds')?.check({ clauses: [CLAUSE], diff: null, failures: [], tree: { root } });
}

/** Clause: keepers/a-keeper-does-four-jobs-check-answer-sharpen-and-maintain-and (what a check may assume). */
async function checkSharpenRules(): Promise<void> {
  const message = await readMessage({ recording: SHARPEN, start: startSharpen });
  const missing = listMissing({ message, parts: CHECK_RULES });
  const hasHint = message.includes(REVISION_HINT);

  assert.deepEqual(missing, []);
  assert.equal(hasHint, false);
}

/** A retry sharpen with exam feedback tells the keeper to read existing check files before revising them. */
async function checkSharpenFeedbackRevisionHint(): Promise<void> {
  const message = await readMessage({ recording: SHARPEN, start: startSharpenWithFeedback });
  const hasHint = message.includes(REVISION_HINT);

  assert.equal(hasHint, true);
}

/** Clause: keepers/a-keeper-does-four-jobs-check-answer-sharpen-and-maintain-and (what a check may assume). */
async function checkMaintainRules(): Promise<void> {
  const message = await readMessage({ recording: MAINTAIN, start: startMaintain });
  const missing = listMissing({ message, parts: CHECK_RULES });

  assert.deepEqual(missing, []);
}

/** Clause: keepers/a-keeper-that-explains-a-failing-check-reports-a-span-what-was (the decision it is asked for). */
async function checkExplainRules(): Promise<void> {
  const message = await readMessage({ recording: CHECK, start: startExplain });
  const missing = listMissing({ message, parts: EXPLAIN_RULES });

  assert.deepEqual(missing, []);
}

/** Clause: keepers/a-keeper-that-explains-a-failing-check-reports-a-span-what-was (a reading is not asked about checks). */
async function checkReadingMessage(): Promise<void> {
  const message = await readMessage({ recording: CHECK, start: startReading });
  const missing = listMissing({ message, parts: EXPLAIN_RULES });

  assert.deepEqual(missing, EXPLAIN_RULES);
}

void describe('the messages of a keeper', () => {
  void it('tell a sharpening keeper what a check may assume', async () => await checkSharpenRules());
  void it('tell a sharpening keeper with exam feedback to inspect existing checks before revising', async () => await checkSharpenFeedbackRevisionHint());
  void it('tell a maintaining keeper what a check may assume', async () => await checkMaintainRules());
  void it('ask a keeper explaining a failing check whether the code or the check is at fault', async () => await checkExplainRules());
  void it('leave the check question out of a reading with no failing check', async () => await checkReadingMessage());
});
