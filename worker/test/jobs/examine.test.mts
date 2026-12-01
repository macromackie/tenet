/** The exam pipeline with a fake keeper and a fake examiner, through the real gate, runner and sandbox. */
import { strict as assert } from 'node:assert';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Effect } from 'effect';
import { decideContracts, runContractExams } from '../../jobs/index.mts';
import type { Case, Contract, Event, ProposedCheck, ReceiptEntry } from '../../protocol/index.mts';
import { buildCases, buildCheckRequest, buildExamineRequest, buildProject, type CheckSpec, type FakeScript, type KeeperSharpenInput, openTestPorts, type TestPorts } from './support/index.mts';

const CLAUSE = 'money';
const GOOD = { body: "grep -q '^ok' src/value.txt\n", name: 'good.sh' } as const satisfies CheckSpec;
const FALSE_ALARM = { body: 'grep -qx ok src/value.txt\n', name: 'strict.sh' } as const satisfies CheckSpec;
const CASES = buildCases({ clause: CLAUSE });
const GONE = { edits: [{ find: 'gone', path: 'src/value.txt', replace: 'x' }], expected: 'violated', kind: 'bug', name: 'gone', why: 'stale' } as const satisfies Case;
const GOOD_RUN = ['/bin/sh', '{assets}/checks/good.sh'] as const;

/** The check files of a test project are written one after another. */
const WRITE_CONCURRENCY = 1;

/** A built project with the contract a test examines. */
type Project = { readonly contract: Contract; readonly root: string };

/** What the fake keeper proposes on one `sharpen`. */
type ListChecks = (input: KeeperSharpenInput) => readonly ProposedCheck[];

/** Input of `buildExamProject`. */
type BuildExamProjectInput = { readonly context: TestContext };

/**
 * A project with one clause, no receipt entry and no cases yet. Both checks are already written under
 * `assets/checks/`, as the keeper writes them through its own tool.
 */
async function buildExamProject({ context }: BuildExamProjectInput): Promise<Project> {
  const built = await buildProject({ clauses: [{ hasExam: false, id: CLAUSE }], context, files: { 'src/value.txt': 'ok\n' } });
  const checks = join(built.root, built.contract.dir, 'assets/checks');
  const cases = join(built.root, built.contract.dir, 'assets/cases');

  async function writeCheck(check: CheckSpec): Promise<void> {
    const path = join(checks, check.name);

    await writeFile(path, check.body);
  }

  const writing = Effect.forEach([GOOD, FALSE_ALARM], (check) => Effect.promise(async () => await writeCheck(check)), { concurrency: WRITE_CONCURRENCY });

  await rm(cases, { force: true, recursive: true });
  await mkdir(checks, { recursive: true });
  await Effect.runPromise(writing);

  return { contract: built.contract, root: built.root };
}

/** Input of `buildProposed`. */
type BuildProposedInput = { readonly check: CheckSpec };

/** A sharpen answer that proposes one check. */
function buildProposed({ check }: BuildProposedInput): readonly ProposedCheck[] {
  return [{ clause: CLAUSE, files: [`checks/${check.name}`], run: ['/bin/sh', `{assets}/checks/${check.name}`] }];
}

/** Proposes nothing. */
function listNothing(): readonly ProposedCheck[] {
  return [];
}

/** Proposes the good check. */
function listGood(): readonly ProposedCheck[] {
  return buildProposed({ check: GOOD });
}

/** Proposes the false alarm. */
function listFalseAlarm(): readonly ProposedCheck[] {
  return buildProposed({ check: FALSE_ALARM });
}

/** Input of `listFalseAlarmFirst`: the input of the keeper's `sharpen` job. */
type ListFalseAlarmFirstInput = KeeperSharpenInput;

/** Proposes the false alarm before the first exam, then the good check once the gate fed back. */
function listFalseAlarmFirst({ feedback }: ListFalseAlarmFirstInput): readonly ProposedCheck[] {
  if (feedback.length === 0) {
    return listFalseAlarm();
  }

  return listGood();
}

/** Input of `runExam`. `listChecks` answers each sharpen of the fake keeper. */
type RunExamInput = { readonly listChecks?: ListChecks; readonly project: Project };

/** Examines the clause with sharpening, and returns the events and the fakes' calls. */
async function runExam({ listChecks = listNothing, project }: RunExamInput): Promise<TestPorts> {
  const { contract, root } = project;
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { money: [CLAUSE] }, sharpen: true }, root });
  const script: FakeScript = { cases: CASES, listChecks };
  const opened = openTestPorts({ request, script });

  await runContractExams({ feedback: [], listedFirst: [], ports: opened.ports, selected: [{ contract, ids: [CLAUSE] }], shouldSharpen: true });

  return opened;
}

/** The receipt entry the job emitted. */
function readEntry(events: readonly Event[]): ReceiptEntry {
  const receipt = events.find((event) => event.event === 'receipt');

  assert.ok(receipt?.event === 'receipt');

  return receipt.entry;
}

/** The runs of the listed checks of an entry. */
function readRuns(entry: ReceiptEntry): readonly (readonly string[])[] {
  return entry.checks.map((check) => check.run);
}

/** The paths of every `wrote` event. */
function readWrote(events: readonly Event[]): readonly string[] {
  return events.flatMap((event) => {
    if (event.event !== 'wrote') {
      return [];
    }

    return [event.path];
  });
}

/** Input of `checkExamined`. */
type CheckExaminedInput = { readonly entry: ReceiptEntry; readonly project: Project };

/** Runs a `check` job on the contract with the examined entry, and returns each clause's state and decider. */
async function checkExamined({ entry, project }: CheckExaminedInput): Promise<readonly unknown[]> {
  const contract = { ...project.contract, receipt: { clauses: { money: entry }, contract: 'money', schema: 'tenet.receipt/1' } } as const;
  const request = buildCheckRequest({ contracts: [contract], payload: { base: null, changed: [], clauses: { money: [CLAUSE] } }, root: project.root });
  const { events, ports } = openTestPorts({ request });

  await decideContracts({ ports, selected: [{ contract, ids: [CLAUSE] }] });

  return events.map((event) => event.event === 'clause' && [event.state, event.by]);
}

/** Input of a project file reader or writer. `path` is relative to the project root. */
type ReadProjectFileInput = { readonly path: string; readonly project: Project };

/** The text of a project file. */
async function readProjectFile({ path, project }: ReadProjectFileInput): Promise<string> {
  const full = join(project.root, path);

  return await readFile(full, 'utf-8');
}

/** Input of `writeStaleCases`. */
type WriteStaleCasesInput = { readonly project: Project; readonly stale: unknown };

/** Writes a cases file whose cases no longer apply. */
async function writeStaleCases({ project, stale }: WriteStaleCasesInput): Promise<void> {
  const folder = join(project.root, project.contract.dir, 'assets/cases');
  const casesPath = join(folder, 'money.json');
  const text = JSON.stringify(stale);

  await mkdir(folder, { recursive: true });
  await writeFile(casesPath, text);
}

async function checkCasesAreWrittenCheckThat(context: TestContext): Promise<void> {
  const project = await buildExamProject({ context });
  const { calls, events } = await runExam({ listChecks: listGood, project });
  const entry = readEntry(events);
  const casesText = await readProjectFile({ path: `${project.contract.dir}/assets/cases/money.json`, project });
  const parsed: unknown = JSON.parse(casesText);
  const decided = await checkExamined({ entry, project });
  const seen = { decided, parsed, runs: readRuns(entry), settled: entry.settled_by, writes: calls.writeCases.length, written: readWrote(events) };

  assert.deepEqual(seen, {
    decided: [['holds', 'script']],
    parsed: CASES,
    runs: [GOOD_RUN],
    settled: 'script',
    writes: 1,
    written: ['.contracts/money/assets/cases/money.json', '.contracts/money/assets/checks/good.sh'],
  });
}

async function checkCheckThatFlagsCorrectRewrite(context: TestContext): Promise<void> {
  const project = await buildExamProject({ context });
  const { calls, events } = await runExam({ listChecks: listFalseAlarmFirst, project });
  const entry = readEntry(events);
  const [first, second] = calls.sharpen;
  const fed = second?.feedback[0];
  const seen = { fed: [fed?.case, fed?.kind], first: first?.feedback, runs: readRuns(entry), settled: entry.settled_by, sharpens: calls.sharpen.length };

  assert.deepEqual(seen, { fed: ['padded', 'rewrite'], first: [], runs: [GOOD_RUN], settled: 'script', sharpens: 2 });
}

async function checkKeeperThatKeepsWritingFalse(context: TestContext): Promise<void> {
  const project = await buildExamProject({ context });
  const { calls, events } = await runExam({ listChecks: listFalseAlarm, project });
  const entry = readEntry(events);

  assert.equal(calls.sharpen.length, 3);
  assert.deepEqual(entry.checks, []);
  assert.equal(entry.settled_by, 'none');
}

async function checkStaleCaseMakesExaminerWrite(context: TestContext): Promise<void> {
  const project = await buildExamProject({ context });
  const stale = { ...CASES, cases: [GONE] };

  await writeStaleCases({ project, stale });

  const { calls } = await runExam({ listChecks: listGood, project });
  const value = await readProjectFile({ path: 'src/value.txt', project });
  const casesText = await readProjectFile({ path: `${project.contract.dir}/assets/cases/money.json`, project });
  const parsed: unknown = JSON.parse(casesText);
  const seen = { parsed, value, written: calls.writeCases.map((call) => call.clause.id) };

  assert.deepEqual(seen, { parsed: CASES, value: 'ok\n', written: [CLAUSE] });
}

/** The helper file the keeper writes for clause `b`, which no entry recorded before. */
const NEW_CHECK_FILE = { body: 'exit 0\n', name: 'b-helper.sh' } as const satisfies CheckSpec;

/** Input of `buildWriter`. `folder` is the contract's checks folder on disk. */
type BuildWriterInput = { readonly folder: string };

/** Input of `listGoodWithHelper`: the input of the keeper's `sharpen` job. */
type ListGoodWithHelperInput = KeeperSharpenInput;

/** A sharpen that, for clause `b` only, really writes a new helper file and proposes the good check. */
function buildWriter({ folder }: BuildWriterInput): NonNullable<FakeScript['listChecks']> {
  return async function listGoodWithHelper({ clauses }: ListGoodWithHelperInput): Promise<readonly ProposedCheck[]> {
    if (!clauses.includes('b')) {
      return [];
    }

    const helperPath = join(folder, NEW_CHECK_FILE.name);

    await writeFile(helperPath, NEW_CHECK_FILE.body);

    return [{ clause: 'b', files: [`checks/${GOOD.name}`, `checks/${NEW_CHECK_FILE.name}`], run: [...GOOD_RUN] }];
  };
}

async function checkSharpenThatWritesCheckFile(context: TestContext): Promise<void> {
  const { contract, root } = await buildProject({ clauses: [{ checks: [GOOD], id: 'a' }, { hasExam: false, id: 'b' }, { id: 'c', settledBy: 'reading' }], context, files: { 'src/value.txt': 'ok\n' } });
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { money: ['b'] }, sharpen: true }, root });
  const folder = join(root, contract.dir, 'assets/checks');
  const listChecks = buildWriter({ folder });
  const opened = openTestPorts({ request, script: { cases: CASES, listChecks } });

  await runContractExams({ feedback: [], listedFirst: [], ports: opened.ports, selected: [{ contract, ids: ['b'] }], shouldSharpen: true });

  const receipts = opened.events.flatMap((event) => {
    if (event.event !== 'receipt') {
      return [];
    }

    return [event.clause];
  });

  assert.deepEqual({ receipts, sharpens: opened.calls.sharpen.length }, { receipts: ['b', 'a'], sharpens: 1 });
}

void describe('examine', () => {
  // Clause clause-state/a-clause-settled-by-script-holds-when-all-its-checks-pass-and-no
  void it('cases are written, a check that passes them is listed, and the clause is then settled by script', async (context) => await checkCasesAreWrittenCheckThat(context));
  // Clause gate/a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every-case
  void it('a check that flags a correct rewrite is dropped, fed back, and the keeper sharpens again', async (context) => await checkCheckThatFlagsCorrectRewrite(context));
  // Clause gate/a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every-case
  void it('a keeper that keeps writing false alarms sharpens at most two more times, and the clause is not settled', async (context) => await checkKeeperThatKeepsWritingFalse(context));
  // Clause gate/the-gate-applies-a-case-to-a-copy-of-the-project-and-never-changes-the
  void it('a stale case makes the examiner write new cases, and the project is never changed', async (context) => await checkStaleCaseMakesExaminerWrite(context));
  // Clause gate/a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every-case
  void it('a sharpen that writes a check file sends the other clauses whose entries no longer match the files through the gate again, and no other', async (context) => await checkSharpenThatWritesCheckFile(context));
});
