/** The exam pipeline with a fake keeper and a fake examiner, through the real gate, runner and sandbox. */
import { strict as assert } from 'node:assert';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { decideContracts, runContractExams } from 'tenet/jobs';
import type { Case, Contract, Event, ProposedCheck, ReceiptEntry } from 'tenet/protocol';
import { buildCases, buildCheckRequest, buildExamineRequest, buildProject, type CheckSpec, type FakeScript, type KeeperSharpenInput, openTestPorts, type TestPorts } from './support/index.mts';

const CLAUSE = 'money';
const GOOD = { body: "grep -q '^ok' src/value.txt\n", name: 'good.sh' } as const satisfies CheckSpec;
const FALSE_ALARM = { body: 'grep -qx ok src/value.txt\n', name: 'strict.sh' } as const satisfies CheckSpec;
const CASES = buildCases({ clause: CLAUSE });
const GONE = { edits: [{ find: 'gone', path: 'src/value.txt', replace: 'x' }], expected: 'violated', kind: 'bug', name: 'gone', why: 'stale' } as const satisfies Case;
const GOOD_RUN = ['/bin/sh', '{assets}/checks/good.sh'] as const;

/** A built project with the contract a test examines. */
type Project = { readonly contract: Contract; readonly root: string };

/** Picks which checks the fake keeper writes and proposes on one `sharpen`. */
type PickCheck = (input: KeeperSharpenInput) => readonly CheckSpec[];
type BuildExamProjectInput = { readonly context: TestContext };
type BuildCheckProposerInput = { readonly folder: string; readonly pickChecks: PickCheck };
type PickFalseAlarmFirstInput = KeeperSharpenInput;
type RunExamInput = { readonly pickChecks: PickCheck; readonly project: Project };
type ReadCheckFilesInput = { readonly project: Project };
type CheckExaminedInput = { readonly entry: ReceiptEntry; readonly project: Project };
type ReadProjectFileInput = { readonly path: string; readonly project: Project };
type WriteStaleCasesInput = { readonly project: Project; readonly stale: unknown };

/** A project with one clause, no receipt entry, no cases and an empty `assets/checks/` folder. */
async function buildExamProject({ context }: BuildExamProjectInput): Promise<Project> {
  const built = await buildProject({ clauses: [{ hasExam: false, id: CLAUSE }], context, files: { 'src/value.txt': 'ok\n' } });
  const checks = join(built.root, built.contract.dir, 'assets/checks');
  const cases = join(built.root, built.contract.dir, 'assets/cases');

  await rm(cases, { force: true, recursive: true });
  await rm(checks, { force: true, recursive: true });
  await mkdir(checks, { recursive: true });

  return { contract: built.contract, root: built.root };
}

/** Writes each picked check under `assets/checks/`, as the keeper writes it through its tool, and proposes it. */
function buildCheckProposer({ folder, pickChecks }: BuildCheckProposerInput): NonNullable<FakeScript['listChecks']> {
  return async function writeAndPropose(input: KeeperSharpenInput): Promise<readonly ProposedCheck[]> {
    const picked = pickChecks(input);
    const proposed: ProposedCheck[] = [];

    for (const check of picked) {
      const path = join(folder, check.name);

      // oxlint-disable-next-line no-await-in-loop -- A sharpen proposes at most one check here.
      await writeFile(path, check.body);
      proposed.push({ clause: CLAUSE, files: [`checks/${check.name}`], run: ['/bin/sh', `{assets}/checks/${check.name}`] });
    }

    return proposed;
  };
}

function pickGood(): readonly CheckSpec[] {
  return [GOOD];
}

function pickFalseAlarm(): readonly CheckSpec[] {
  return [FALSE_ALARM];
}

function pickFalseAlarmFirst({ feedback }: PickFalseAlarmFirstInput): readonly CheckSpec[] {
  if (feedback.length === 0) {
    return pickFalseAlarm();
  }

  return pickGood();
}

/** Examines the clause with sharpening, and returns the events and the fakes' calls. */
async function runExam({ pickChecks, project }: RunExamInput): Promise<TestPorts> {
  const { contract, root } = project;
  const folder = join(root, contract.dir, 'assets/checks');
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { money: [CLAUSE] }, sharpen: true }, root });
  const listChecks = buildCheckProposer({ folder, pickChecks });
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

/** The basenames of check files reported by `wrote` events under `assets/checks/`. */
function readWroteChecks(events: readonly Event[]): readonly string[] {
  return events.flatMap((event) => {
    if (event.event !== 'wrote' || !event.path.includes('/assets/checks/')) {
      return [];
    }

    return [basename(event.path)];
  });
}

/** The filenames left under the contract's `assets/checks/` folder. */
async function readCheckFiles({ project }: ReadCheckFilesInput): Promise<readonly string[]> {
  const folder = join(project.root, project.contract.dir, 'assets/checks');
  const names = await readdir(folder);

  return names.toSorted();
}

/** Runs a `check` job on the contract with the examined entry, and returns each clause's state and decider. */
async function checkExamined({ entry, project }: CheckExaminedInput): Promise<readonly unknown[]> {
  const contract = { ...project.contract, receipt: { clauses: { money: entry }, contract: 'money', schema: 'tenet.receipt/1' } } as const;
  const request = buildCheckRequest({ contracts: [contract], payload: { base: null, changed: [], clauses: { money: [CLAUSE] } }, root: project.root });
  const { events, ports } = openTestPorts({ request });

  await decideContracts({ ports, selected: [{ contract, ids: [CLAUSE] }] });

  return events.map((event) => event.event === 'clause' && [event.state, event.by]);
}

async function readProjectFile({ path, project }: ReadProjectFileInput): Promise<string> {
  const full = join(project.root, path);

  return await readFile(full, 'utf-8');
}

async function writeStaleCases({ project, stale }: WriteStaleCasesInput): Promise<void> {
  const folder = join(project.root, project.contract.dir, 'assets/cases');
  const casesPath = join(folder, 'money.json');
  const text = JSON.stringify(stale);

  await mkdir(folder, { recursive: true });
  await writeFile(casesPath, text);
}

async function checkCasesAreWrittenCheckThat(context: TestContext): Promise<void> {
  const project = await buildExamProject({ context });
  const { calls, events } = await runExam({ pickChecks: pickGood, project });
  const entry = readEntry(events);
  const casesText = await readProjectFile({ path: `${project.contract.dir}/assets/cases/money.json`, project });
  const parsed: unknown = JSON.parse(casesText);
  const decided = await checkExamined({ entry, project });
  const names = await readCheckFiles({ project });
  const seen = { decided, names, parsed, runs: readRuns(entry), settled: entry.settled_by, writes: calls.writeCases.length, written: readWrote(events) };

  assert.deepEqual(seen, {
    decided: [['holds', 'script']],
    names: ['good.sh'],
    parsed: CASES,
    runs: [GOOD_RUN],
    settled: 'script',
    writes: 1,
    written: ['.contracts/money/assets/cases/money.json', '.contracts/money/assets/checks/good.sh'],
  });
}

async function checkCheckThatFlagsCorrectRewrite(context: TestContext): Promise<void> {
  const project = await buildExamProject({ context });
  const { calls, events } = await runExam({ pickChecks: pickFalseAlarmFirst, project });
  const entry = readEntry(events);
  const [first, second] = calls.sharpen;
  const fed = second?.feedback[0];
  const names = await readCheckFiles({ project });
  const named = entry.checks.flatMap((check) => Object.keys(check.files));
  const seen = { fed: [fed?.case, fed?.kind], first: first?.feedback, named, names, runs: readRuns(entry), settled: entry.settled_by, sharpens: calls.sharpen.length, wrote: readWroteChecks(events) };

  assert.deepEqual(seen, { fed: ['padded', 'rewrite'], first: [], named: ['checks/good.sh'], names: ['good.sh'], runs: [GOOD_RUN], settled: 'script', sharpens: 2, wrote: ['good.sh'] });
}

async function checkKeeperThatKeepsWritingFalse(context: TestContext): Promise<void> {
  const project = await buildExamProject({ context });
  const { calls, events } = await runExam({ pickChecks: pickFalseAlarm, project });
  const entry = readEntry(events);
  const names = await readCheckFiles({ project });
  const wrote = readWroteChecks(events);

  assert.deepEqual(
    { checks: entry.checks, names, settled: entry.settled_by, sharpens: calls.sharpen.length, wrote },
    { checks: [], names: [], settled: 'none', sharpens: 3, wrote: [] },
  );
}

async function checkStaleCaseMakesExaminerWrite(context: TestContext): Promise<void> {
  const project = await buildExamProject({ context });
  const stale = { ...CASES, cases: [GONE] };

  await writeStaleCases({ project, stale });

  const { calls } = await runExam({ pickChecks: pickGood, project });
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
  // Clause gate/a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every-case
  void it('cases are written, a check that passes them is listed, stays on disk with its wrote event, and settles the clause by script', async (context) => await checkCasesAreWrittenCheckThat(context));
  // Clause gate/a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every-case
  // Clause contract-format/everything-tenet-generates-for-a-contract-lives-in-that-contract
  void it('a check that flags a correct rewrite is dropped, removed from disk, fed back, and the keeper sharpens again', async (context) => await checkCheckThatFlagsCorrectRewrite(context));
  // Clause gate/a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every-case
  // Clause contract-format/everything-tenet-generates-for-a-contract-lives-in-that-contract
  void it('a keeper that keeps writing false alarms sharpens at most two more times, leaves no orphan check or wrote event, and does not settle', async (context) => await checkKeeperThatKeepsWritingFalse(context));
  // Clause gate/the-gate-applies-a-case-to-a-copy-of-the-project-and-never-changes-the
  void it('a stale case makes the examiner write new cases, and the project is never changed', async (context) => await checkStaleCaseMakesExaminerWrite(context));
  // Clause gate/a-check-is-listed-in-the-receipt-only-if-it-gives-holds-on-every-case
  void it('a sharpen that writes a check file sends the other clauses whose entries no longer match the files through the gate again, and no other', async (context) => await checkSharpenThatWritesCheckFile(context));
});
