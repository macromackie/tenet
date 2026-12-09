/** One `improve` round through the real job wiring, gate and sandbox, with a fake keeper, examiner and lead. */
import { strict as assert } from 'node:assert';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { runWeakestImprovement } from 'tenet/jobs';
import type { AgentInput, AgentOutcome, Contract, Decision, Event, Maintenance, Request } from 'tenet/protocol';
import { buildPackContract, buildProject, type ClauseSpec, type FakeCalls, type FakeScript, openTestPorts, SETTINGS } from './support/index.mts';

/** A clamp whose doc keeps `high` in the range, and whose code moves it out: the planted bug. */
const CLAMP = [
  '/** Clamps `value` into [low, high]. A value inside the range, `high` included, is returned unchanged. */',
  'export function clamp(value, low, high) {',
  '  if (value < low) return low;',
  '  if (value >= high) return high - 1;',
  '  return value;',
  '}',
  '',
].join('\n');

/** The clean version the fake lead writes from the signature view each time, and the inputs it proposes. */
const CLEAN = {
  costUsd: 0,
  submitted: {
    code: 'export function clamp(value, low, high) { return Math.min(Math.max(value, low), high); }\n',
    inputs: 'export default () => [[5, 0, 10], [10, 0, 10], [12, 0, 10], [-1, 0, 10]];\n',
  },
  turns: 1,
} as const satisfies AgentOutcome;

/** The fake lead names the clause the results break. */
const NAMED = { costUsd: 0, submitted: { clause: 'in-range', why: 'clamp(10, 0, 10) is 9, outside the value it keeps' }, turns: 1 } as const satisfies AgentOutcome;

/** The fake lead finds that every clause allows the results. */
const UNNAMED = { costUsd: 0, submitted: { clause: 'none', why: 'no clause speaks of the upper end' }, turns: 1 } as const satisfies AgentOutcome;

/** One check that passes, and a clause settled by it, one settled by reading, and one with no exam yet. */
const CLAUSES = [
  { checks: [{ body: 'exit 0\n', name: 'pass.sh' }], id: 'in-range' },
  { id: 'read-only', settledBy: 'reading' },
  { hasExam: false, id: 'unchecked' },
] as const;

/** The examiner confirms every candidate it reads. */
const CONFIRMS = { second: { verdict: 'bug', why: 'the doc keeps high in the range' } } as const satisfies FakeScript;


type Round = { readonly calls: FakeCalls; readonly events: readonly Event[]; readonly hasFailed: boolean; readonly lead: readonly AgentInput[] };

/**
 * Input of `runRound`. `named` is the lead's answer to which clause the results break, `NAMED` by default, and
 * `script` what the fakes answer, `CONFIRMS` by default.
 */
type RunRoundInput = {
  readonly contract: Contract;
  readonly files: readonly string[];
  readonly named?: AgentOutcome;
  readonly root: string;
  readonly script?: FakeScript;
};

/** Runs `improve` on the given files, with three clean versions and the clause they break scripted for the lead. */
async function runRound({ contract, files, named = NAMED, root, script = CONFIRMS }: RunRoundInput): Promise<Round> {
  const stateDirectory = join(root, '.tenet');
  const request: Request<'improve'> = { contracts: [contract], job: 'improve', payload: { files, paths: [] }, protocol: 1, root, settings: SETTINGS, state_dir: stateDirectory };
  const { calls, events, ports } = openTestPorts({ request, script });
  const asked: AgentInput[] = [];

  async function runAgent(input: AgentInput): Promise<AgentOutcome> {
    asked.push(input);

    if (input.job === 'shadow-clause') {
      return await Promise.resolve(named);
    }

    return await Promise.resolve(CLEAN);
  }

  const models = Option.getOrThrow(ports.models);
  const lead = { emit: ports.emit, model: SETTINGS.models.lead, runAgent, tools: [ports.lead.read] };
  const home = { isPrivate: false, root, stateDirectory };
  const failure = await runWeakestImprovement({ home, lead, models, ports, request });

  return { calls, events, hasFailed: Option.isSome(failure), lead: asked };
}

type BuildClampInput = { readonly clauses?: readonly ClauseSpec[]; readonly context: TestContext };

/** The project with the planted bug and its function contract, and the file the shared exam cases edit. */
async function buildClamp({ clauses = CLAUSES, context }: BuildClampInput): Promise<Pick<RunRoundInput, 'contract' | 'root'>> {
  const built = await buildProject({ clauses, context, files: { 'src/clamp.mjs': CLAMP, 'src/value.txt': 'ok\n' } });

  return { contract: { ...built.contract, governed: ['src/clamp.mjs'], kind: 'function' }, root: built.root };
}

type ListSharpenedInput = Pick<Round, 'calls'>;

/** The ids of the clauses the keeper sharpened in a round, each once, sorted. */
function listSharpened({ calls }: ListSharpenedInput): readonly string[] {
  const sharpened = calls.sharpen.flatMap((call) => call.clauses);
  const sharpenedIds = new Set(sharpened);

  return [...sharpenedIds].toSorted();
}

type ReadFunnelInput = Pick<Round, 'events'>;

/** The funnel event of a round, which every round ends with. */
function readFunnel({ events }: ReadFunnelInput): Event {
  const found = events.find((event) => event.event === 'funnel');
  const funnel = Option.fromUndefinedOr(found);

  return Option.getOrThrow(funnel);
}

/**
 * Clause: tenet-improve-works-on-the-weakest-piece-first-and-stops-at-its (the round sharpens only the clauses unverified
 * or settled by reading, and its funnel counts the shadow candidate). Clause:
 * a-shadow-rewrite-is-written-without-the-original-body (clean versions that agree with each other and disagree with the
 * code give a candidate, which the second reader judges).
 */
async function checkRound(context: TestContext): Promise<void> {
  const project = await buildClamp({ context });
  const round = await runRound({ ...project, files: ['src/clamp.mjs'] });
  const weak = listSharpened(round);
  const shown = JSON.stringify([round.events, round.calls.judge]);
  const funnel = readFunnel(round);

  assert.deepEqual([round.hasFailed, round.lead.length, weak], [false, 4, ['read-only', 'unchecked']]);
  assert.match(shown, /"progress","text":"3 clean versions of clamp in src\/clamp\.mjs[^"]*1 candidate, reported against in-range"/v);
  assert.match(shown, /\{"candidate":\{"clause":\{"id":"in-range"/v);
  assert.match(shown, /input: clamp\(10,0,10\)\\noriginal: 9\\nclean version 1: 10/v);
  assert.partialDeepStrictEqual(funnel, { bugs_confirmed: 1, candidates: 1, pieces_visited: 1 });
}

function isInRangeScriptHolds(event: Round['events'][number]): boolean {
  if (event.event !== 'clause') {
    return false;
  }

  return event.state === 'holds' && event.clause === 'in-range' && event.by === 'script';
}

/** Clause: a-shadow-rewrite-is-written-without-the-original-body (a disagreement that breaks no clause is no candidate). */
async function checkUnnamedDropped(context: TestContext): Promise<void> {
  const project = await buildClamp({ context });
  const round = await runRound({ ...project, files: ['src/clamp.mjs'], named: UNNAMED });
  const shown = JSON.stringify(round.events);
  const funnel = readFunnel(round);
  const hasInRangeHolds = round.events.some((event) => isInRangeScriptHolds(event));

  assert.match(shown, /1 candidate, dropped because the lead named no clause the results break \(none\): no clause speaks of the upper end"/v);
  assert.deepEqual([round.calls.judge, funnel], [[], { bugs_confirmed: 0, candidates: 0, clauses_passed: 1, event: 'funnel', fixes_kept: 0, pieces_visited: 1 }]);
  assert.equal(hasInRangeHolds, true);
}

/** Clause: tenet-improve-works-on-the-weakest-piece-first-and-stops-at-its (an unedited synced pack contract is never sharpened). */
async function checkPackUntouched(context: TestContext): Promise<void> {
  const project = await buildClamp({ context });
  const contract = buildPackContract(project);
  const round = await runRound({ contract, files: [], root: project.root });
  const funnel = readFunnel(round);
  const weak = listSharpened(round);

  assert.deepEqual([weak, round.calls.writeCases], [[], []]);
  assert.partialDeepStrictEqual(funnel, { pieces_visited: 1 });
}

/** The clauses of `CLAUSES`, with the one that has no exam derived from the doc. */
const DERIVED_CLAUSES = [CLAUSES[0], CLAUSES[1], { hasExam: false, id: 'unchecked', source: { from: 'the doc comment', type: 'derived' } }] as const;

/** The keeper's reading: the derived clause fails on today's code. */
function decideUnchecked(): readonly Decision[] {
  return [{ clause: 'unchecked', findings: [], state: 'violated', why: 'clamp(10, 0, 10) returns 9' }];
}

/** The keeper reports the derived clause failing on today's code, as a question during sharpen and in its reading. */
const REPORTS = {
  ...CONFIRMS,
  check: decideUnchecked,
  raised: { asked_by: 'keeper', clause: 'unchecked', id: 'q-1', kind: 'failing_derived', options: [{ effect: { do: 'fix' }, key: 'f', label: 'fix the code' }], text: 'unchecked fails today.' },
} as const satisfies FakeScript;

/** Clause: a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (reading failure reaches the funnel once). */
async function checkReadingCandidate(context: TestContext): Promise<void> {
  const project = await buildClamp({ clauses: DERIVED_CLAUSES, context });
  const round = await runRound({ ...project, files: ['src/clamp.mjs'], script: REPORTS });
  const judged = round.calls.judge.map((call) => call.candidate.clause.id);
  const questions = round.events.filter((event) => event.event === 'question');
  const funnel = readFunnel(round);

  const sorted = judged.toSorted();
  const calls = JSON.stringify(round.calls.judge);

  assert.deepEqual([sorted, questions], [['in-range', 'unchecked'], []]);
  assert.match(calls, /"failures":\[\{"by":"reading","why":"clamp\(10, 0, 10\) returns 9"\},\{"by":"reading","why":"unchecked fails today\."\}\]/v);
  assert.partialDeepStrictEqual(funnel, { bugs_confirmed: 2, candidates: 2 });
}

/** The clauses of `CLAUSES`, with the listed check of `in-range` failing on today's code. */
const FAILING_CLAUSES = [{ checks: [{ body: 'echo clamp keeps high out; exit 1\n', name: 'fail.sh' }], id: 'in-range' }, CLAUSES[1], CLAUSES[2]] as const;

/** Clause: a-clause-that-is-violated-on-today-s-code-is-a-candidate-bug-and (check and shadow failures merge once). */
async function checkOneCandidate(context: TestContext): Promise<void> {
  const project = await buildClamp({ clauses: FAILING_CLAUSES, context });
  const round = await runRound({ ...project, files: ['src/clamp.mjs'] });
  const judged = round.calls.judge.map((call) => call.candidate.clause.id);
  const evidence = round.calls.judge.flatMap((call) => call.candidate.failures.map((failure) => failure.by));
  const shown = JSON.stringify(round.calls.judge);
  const funnel = readFunnel(round);

  assert.deepEqual([judged, evidence], [['in-range'], ['check', 'check']]);
  assert.match(shown, /clamp keeps high out/v);
  assert.match(shown, /input: clamp\(10,0,10\)/v);
  assert.partialDeepStrictEqual(funnel, { bugs_confirmed: 1, candidates: 1 });
}

/** Input of `buildMaintainedRound`. */
type BuildMaintainedRoundInput = { readonly context: TestContext };

/**
 * The clamp project with the sentence of `in-range` changed since its exam, so its keeper maintains it, and a script
 * whose maintain writes a new check file and proposes it, as a keeper may.
 */
async function buildMaintainedRound({ context }: BuildMaintainedRoundInput): Promise<RunRoundInput & { readonly folder: string }> {
  const { contract, root } = await buildClamp({ context });
  const folder = join(root, contract.dir, 'assets/checks');
  const clauses = contract.clauses.map((clause) => ({ ...clause, sentence: `${clause.sentence} Changed.` }));

  async function writeExtra(): Promise<Maintenance> {
    const path = join(folder, 'extra.sh');

    await mkdir(folder, { recursive: true });
    await writeFile(path, 'exit 0\n');

    return { checks: [{ clause: 'in-range', files: ['checks/extra.sh'], run: ['/bin/sh', '{assets}/checks/extra.sh'] }], notes: false };
  }

  return { contract: { ...contract, clauses }, files: ['src/clamp.mjs'], folder, root, script: { ...CONFIRMS, writeMaintenance: writeExtra } };
}

/** Clause contract-format/everything-tenet-generates-for-a-contract-lives-in-that-contract (the maintain step leaves no unnamed check). */
async function checkMaintainLeavesNoOrphan(context: TestContext): Promise<void> {
  const { folder, ...input } = await buildMaintainedRound({ context });
  const round = await runRound(input);
  const names = await readdir(folder);
  const wrote = round.events.filter((event) => event.event === 'wrote' && event.path.endsWith('extra.sh'));

  assert.deepEqual({ names, wrote }, { names: ['pass.sh'], wrote: [] });
}

/** Six unexamined clauses on piece one, so uncapped sharpening would spend the entire $1.50 budget. */
const SIX_UNCHECKED = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'].map((id) => ({ hasExam: false, id }) as const);

/** Answers every lead prompt with no clause broken, for the budget-cap test. */
async function answerUnnamed(): Promise<AgentOutcome> {
  return await Promise.resolve(UNNAMED);
}

/** Runs a two-piece capped `improve` round with a $1.50 budget where piece one has six $0.25 clauses. */
async function runTwoPieceCappedRound(context: TestContext): Promise<Round & { readonly firstContract: string }> {
  const project = await buildClamp({ clauses: SIX_UNCHECKED, context });
  const second = { ...project.contract, clauses: project.contract.clauses.slice(0, 1).map((clause) => ({ ...clause, id: 'other-clause' })), governed: ['src/value.txt'], name: 'second' };
  const stateDirectory = join(project.root, '.tenet');
  const request: Request<'improve'> = { contracts: [project.contract, second], job: 'improve', payload: { files: ['src/clamp.mjs', 'src/value.txt'], paths: [] }, protocol: 1, root: project.root, settings: SETTINGS, state_dir: stateDirectory };
  const { calls, events, ports } = openTestPorts({ request, script: { ...CONFIRMS, budgetUsd: 1.5, casesCostUsd: 0.1, sharpenCostUsd: 0.25 } });
  const models = Option.getOrThrow(ports.models);
  const lead = { emit: ports.emit, model: SETTINGS.models.lead, runAgent: answerUnnamed, tools: [ports.lead.read] };
  const failure = await runWeakestImprovement({ home: { isPrivate: false, root: project.root, stateDirectory }, lead, models, ports, request });

  return { calls, events, firstContract: project.contract.name, hasFailed: Option.isSome(failure), lead: [] };
}

/** Capping one piece's exam queue leaves budget for later pieces instead of spending the whole run on piece one. */
async function checkPieceExamCapLeavesRoomForNextPiece(context: TestContext): Promise<void> {
  const round = await runTwoPieceCappedRound(context);
  const funnel = readFunnel(round);
  const cutClauses = round.events.filter((event) => event.event === 'clause' && event.reason === 'budget' && event.contract === round.firstContract);
  const examinedSecond = round.calls.writeCases.some((call) => call.contract.name === 'second');

  assert.equal(round.hasFailed, false);
  assert.ok(cutClauses.length > 0, 'expected piece one exam cap to defer tail clauses');
  assert.ok(examinedSecond, 'expected piece two to still run exams');
  assert.partialDeepStrictEqual(funnel, { pieces_visited: 2 });
}

void describe('improve round', () => {
  void it('leaves no check file that the maintain step wrote and no entry names', async (context) => await checkMaintainLeavesNoOrphan(context));
  void it('judges a clause that a check and the shadows both name once, with both pieces of evidence', async (context) => await checkOneCandidate(context));
  void it('judges a clause that fails by reading once, as a candidate', async (context) => await checkReadingCandidate(context));
  void it('sharpens weak clauses and confirms the bug that shadow rewrites find', async (context) => await checkRound(context));
  void it('drops a disagreement the lead ties to no clause', async (context) => await checkUnnamedDropped(context));
  void it('never sharpens an unedited pack contract', async (context) => await checkPackUntouched(context));
  void it('caps one piece exam spend while more pieces remain', async (context) => await checkPieceExamCapLeavesRoomForNextPiece(context));
});
