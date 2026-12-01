/** A check file a keeper writes during an exam stays only when a receipt entry names it. */
import { strict as assert } from 'node:assert';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import type { Event, ProposedCheck, ReceiptEntry } from '../../protocol/index.mts';
import { buildProject, type BuiltProject, type CheckSpec, type KeeperSharpenInput, runSharpenExam } from './support/index.mts';

const CLAUSE = 'money';
const GOOD = { body: "grep -q '^ok' src/value.txt\n", name: 'good.sh' } as const satisfies CheckSpec;
const FALSE_ALARM = { body: 'grep -qx ok src/value.txt\n', name: 'strict.sh' } as const satisfies CheckSpec;

/** Input of `runWritingExam`. `pickCheck` picks the one check the fake keeper writes on each sharpen. */
type RunWritingExamInput = { readonly pickCheck: (input: KeeperSharpenInput) => CheckSpec; readonly project: BuiltProject };

/** What the exam left: the clause's receipt entry, the files in `assets/checks/`, and the check files `wrote` events name. */
type ExamLeft = { readonly entry: ReceiptEntry; readonly names: readonly string[]; readonly wrote: readonly string[] };

/** Input of `readExamLeft`. `folder` is the checks folder on disk. */
type ReadExamLeftInput = { readonly events: readonly Event[]; readonly folder: string };

/** What an exam left, read from its events and the checks folder. */
async function readExamLeft({ events, folder }: ReadExamLeftInput): Promise<ExamLeft> {
  const receipt = events.find((event) => event.event === 'receipt');
  const names = await readdir(folder);

  const wrote = events.flatMap((event) => {
    if (event.event !== 'wrote' || !event.path.includes('/assets/checks/')) {
      return [];
    }

    return [basename(event.path)];
  });

  assert.ok(receipt?.event === 'receipt');

  return { entry: receipt.entry, names, wrote };
}

/** Examines the clause with a keeper that really writes the check `pickCheck` picks under `assets/checks/` and proposes it. */
async function runWritingExam({ pickCheck, project }: RunWritingExamInput): Promise<ExamLeft> {
  const { contract, root } = project;
  const folder = join(root, contract.dir, 'assets/checks');

  async function writeAndPropose(input: KeeperSharpenInput): Promise<readonly ProposedCheck[]> {
    const check = pickCheck(input);
    const path = join(folder, check.name);

    await mkdir(folder, { recursive: true });
    await writeFile(path, check.body);

    return [{ clause: CLAUSE, files: [`checks/${check.name}`], run: ['/bin/sh', `{assets}/checks/${check.name}`] }];
  }

  const events = await runSharpenExam({ clause: CLAUSE, listChecks: writeAndPropose, project });

  return await readExamLeft({ events, folder });
}

/** The check that fails its exam, on every round. */
function pickFalseAlarm(): CheckSpec {
  return FALSE_ALARM;
}

/** The check that passes its exam, on every round. */
function pickGood(): CheckSpec {
  return GOOD;
}

/** Input of `pickByRound`: the input of the keeper's `sharpen` job. */
type PickByRoundInput = KeeperSharpenInput;

/** The false alarm before the first exam, then the good check once the gate fed back. */
function pickByRound({ feedback }: PickByRoundInput): CheckSpec {
  const round = Math.min(feedback.length, 1);

  return [FALSE_ALARM, GOOD].at(round) ?? GOOD;
}

/** Input of `openProject`. */
type OpenProjectInput = { readonly context: TestContext };

/** A project with one clause that has no exam yet. */
async function openProject({ context }: OpenProjectInput): Promise<BuiltProject> {
  return await buildProject({ clauses: [{ hasExam: false, id: CLAUSE }], context, files: { 'src/value.txt': 'ok\n' } });
}

async function checkCheckThatFailsItsExam(context: TestContext): Promise<void> {
  const project = await openProject({ context });
  const left = await runWritingExam({ pickCheck: pickFalseAlarm, project });

  assert.deepEqual({ checks: left.entry.checks, names: left.names, wrote: left.wrote }, { checks: [], names: [], wrote: [] });
}

async function checkCheckThatPassesItsExam(context: TestContext): Promise<void> {
  const project = await openProject({ context });
  const left = await runWritingExam({ pickCheck: pickGood, project });
  const runs = left.entry.checks.map((check) => check.run);

  assert.deepEqual({ names: left.names, runs, wrote: left.wrote }, { names: ['good.sh'], runs: [['/bin/sh', '{assets}/checks/good.sh']], wrote: ['good.sh'] });
}

async function checkCheckThatFailedEarlierRound(context: TestContext): Promise<void> {
  const project = await openProject({ context });
  const left = await runWritingExam({ pickCheck: pickByRound, project });
  const named = left.entry.checks.flatMap((check) => Object.keys(check.files));

  assert.deepEqual({ named, names: left.names, wrote: left.wrote }, { named: ['checks/good.sh'], names: ['good.sh'], wrote: ['good.sh'] });
}

void describe('orphan checks', () => {
  // Clause contract-format/everything-tenet-generates-for-a-contract-lives-in-that-contract
  void it('a check that fails its exam leaves no file under assets/checks and no wrote event', async (context) => await checkCheckThatFailsItsExam(context));
  // Clause gate/a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every-case
  void it('a check that passes its exam is listed, stays on disk, and keeps its wrote event', async (context) => await checkCheckThatPassesItsExam(context));
  // Clause contract-format/everything-tenet-generates-for-a-contract-lives-in-that-contract
  void it('a check that failed an earlier round of the same exam leaves no file once a later round lists another', async (context) => await checkCheckThatFailedEarlierRound(context));
});
