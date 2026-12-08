/** Exam stages: screen cases once, sharpen scripts without reading, and qualify reading at most once at the end. */
import { strict as assert } from 'node:assert';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { runContractExams } from 'tenet/jobs';
import type { Decision, ProposedCheck } from 'tenet/protocol';
import { buildCases, buildExamineRequest, buildProject, type KeeperCheckInput, type KeeperSharpenInput, openTestPorts } from './support/index.mts';

const TARGET = 'stage-clause';
const PASS_SCRIPT = { body: "grep -q '^ok' src/value.txt\n", name: 'pass.sh' } as const;
const STRICT_SCRIPT = { body: 'grep -qx ok src/value.txt\n', name: 'bad.sh' } as const;
const SUITE_CASES = buildCases({ clause: TARGET });

/** Input of `buildCheckProject`. */
type BuildCheckProjectInput = { readonly context: TestContext };

/** A one-clause project with both `pass.sh` and `bad.sh` ready under `assets/checks/`. */
async function buildCheckProject({ context }: BuildCheckProjectInput) {
  const built = await buildProject({ clauses: [{ hasExam: false, id: TARGET }], context, files: { 'src/value.txt': 'ok\n' } });
  const checks = join(built.root, built.contract.dir, 'assets/checks');
  const passPath = join(checks, PASS_SCRIPT.name);
  const strictPath = join(checks, STRICT_SCRIPT.name);

  await mkdir(checks, { recursive: true });
  await writeFile(passPath, PASS_SCRIPT.body);
  await writeFile(strictPath, STRICT_SCRIPT.body);

  return built;
}

/** Proposes the false alarm first, then the good check once the gate feeds back. */
function listFalseAlarmThenGood({ feedback }: KeeperSharpenInput): readonly ProposedCheck[] {
  if (feedback.length === 0) {
    return [{ clause: TARGET, files: [`checks/${STRICT_SCRIPT.name}`], run: ['/bin/sh', `{assets}/checks/${STRICT_SCRIPT.name}`] }];
  }

  return [{ clause: TARGET, files: [`checks/${PASS_SCRIPT.name}`], run: ['/bin/sh', `{assets}/checks/${PASS_SCRIPT.name}`] }];
}

/** Always proposes the false alarm. */
function listAlwaysFalseAlarm(): readonly ProposedCheck[] {
  return [{ clause: TARGET, files: [`checks/${STRICT_SCRIPT.name}`], run: ['/bin/sh', `{assets}/checks/${STRICT_SCRIPT.name}`] }];
}

/** A reading keeper that would pass every case of `SUITE_CASES` if asked. */
function readAccurately({ clauses, tree }: KeeperCheckInput): readonly Decision[] {
  const isBug = tree.case?.edits?.some((edit) => edit.replace === 'bad') ?? false;

  if (isBug) {
    return clauses.map((clause) => ({ clause, findings: [], state: 'violated', why: 'read' }));
  }

  return clauses.map((clause) => ({ clause, findings: [], state: 'holds', why: 'read' }));
}

/** Opens test ports with a counted fixed-suite stub attached to every gate. */
function openSuitePorts(input: Parameters<typeof openTestPorts>[0]) {
  const opened = openTestPorts(input);
  let suiteCalls = 0;

  async function runSuite(): Promise<{ readonly hasPassed: boolean; readonly output: string }> {
    suiteCalls += 1;

    return { hasPassed: true, output: '' };
  }

  function buildGate(gateInput: Parameters<typeof opened.ports.buildGate>[0]) {
    const base = opened.ports.buildGate(gateInput);
    const attached = Option.some(async () => await runSuite());

    return { ...base, runSuite: attached };
  }

  function readSuiteCalls(): number {
    return suiteCalls;
  }

  const ports = { ...opened.ports, buildGate };

  return { ...opened, ports, readSuiteCalls };
}

/** Input of `runStageExam`. */
type RunStageExamInput = {
  readonly contract: Awaited<ReturnType<typeof buildCheckProject>>['contract'];
  readonly listChecks: (input: KeeperSharpenInput) => Promise<readonly ProposedCheck[]> | readonly ProposedCheck[];
  readonly root: string;
};

/** Runs one stage-separation scenario on a built project and returns its observed receipt and call counts. */
async function runStageExam({ contract, listChecks, root }: RunStageExamInput) {
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { money: [TARGET] }, sharpen: true }, root });
  const opened = openSuitePorts({ request, script: { cases: SUITE_CASES, check: readAccurately, listChecks } });

  await runContractExams({ feedback: [], listedFirst: [], ports: opened.ports, selected: [{ contract, ids: [TARGET] }], shouldSharpen: true });

  const receipt = opened.events.find((event) => event.event === 'receipt');

  assert.ok(receipt?.event === 'receipt');

  const checks = receipt.entry.checks.map((check) => check.run);
  const suiteCalls = opened.readSuiteCalls();

  return {
    checks,
    readings: opened.calls.check.length,
    settled: receipt.entry.settled_by,
    sharpens: opened.calls.sharpen.length,
    suiteCalls,
  };
}

/** Input of `runStageScenario`. */
type RunStageScenarioInput = {
  readonly context: TestContext;
  readonly listChecks: RunStageExamInput['listChecks'];
};

/** Runs one stage-separation scenario with a counted fixed-suite stub and returns its observed counts. */
async function runStageScenario({ context, listChecks }: RunStageScenarioInput) {
  const { contract, root } = await buildCheckProject({ context });

  return await runStageExam({ contract, listChecks, root });
}

async function checkScriptSharpeningRunsBeforeReading(context: TestContext): Promise<void> {
  const observed = await runStageScenario({ context, listChecks: listFalseAlarmThenGood });

  assert.deepEqual(observed, {
    checks: [['/bin/sh', `{assets}/checks/${PASS_SCRIPT.name}`]],
    readings: 0,
    settled: 'script',
    sharpens: 2,
    suiteCalls: 1,
  });
}

async function checkScreeningAndReadingRunOnceAcrossSharpenRounds(context: TestContext): Promise<void> {
  const observed = await runStageScenario({ context, listChecks: listAlwaysFalseAlarm });

  assert.deepEqual(observed, {
    checks: [],
    readings: SUITE_CASES.cases.length * 3,
    settled: 'reading',
    sharpens: 3,
    suiteCalls: 1,
  });
}

/** Picks the body written on each sharpen round for the in-place revision test. */
function readRevisionBody({ feedback }: KeeperSharpenInput): string {
  if (feedback.length === 0) {
    return 'exit 0\n';
  }

  return PASS_SCRIPT.body;
}

async function checkInPlaceRevisionDeduplicatesCheck(context: TestContext): Promise<void> {
  const { contract, root } = await buildCheckProject({ context });
  const scriptPath = join(root, contract.dir, 'assets/checks', PASS_SCRIPT.name);
  const run = ['/bin/sh', `{assets}/checks/${PASS_SCRIPT.name}`] as const;

  async function writeRevision(input: KeeperSharpenInput): Promise<readonly ProposedCheck[]> {
    const body = readRevisionBody(input);

    await writeFile(scriptPath, body);

    return [{ clause: TARGET, files: [`checks/${PASS_SCRIPT.name}`], run }];
  }

  const observed = await runStageExam({ contract, listChecks: writeRevision, root });

  assert.deepEqual(observed, { checks: [[...run]], readings: 0, settled: 'script', sharpens: 2, suiteCalls: 1 });
}

void describe('exam stages', () => {
  void it('sharpens a flawed round-0 script into settled_by script with zero reading calls even when reading would pass', async (context) => await checkScriptSharpeningRunsBeforeReading(context));
  void it('screens rewrite cases with the fixed suite once and qualifies reading once after sharpening finishes', async (context) => await checkScreeningAndReadingRunOnceAcrossSharpenRounds(context));
  void it('deduplicates a surviving check revised and resubmitted in place across sharpen rounds', async (context) => await checkInPlaceRevisionDeduplicatesCheck(context));
});
