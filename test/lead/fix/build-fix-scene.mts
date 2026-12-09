/** A small project, two contracts, a scripted keeper and a scripted suite for the fix loop tests. */

import type { TestContext } from 'node:test';
import { Option } from 'effect';
import type { FixContext, FixTarget, RunFixedSuite, RunFixedSuiteInput, SuiteRun } from 'tenet/lead';
import type { AgentOutcome, Decision, Edit, Keeper, State } from 'tenet/protocol';
import { makeProject } from '../../sandbox/index.mts';
import { buildClause, buildEmitter, buildFakeAgent, buildLeadContract, buildReadTool, type Emitter, type FakeAgent } from '../find/index.mts';

/** The project's refunds file. */
export const REFUNDS = 'export const cap = (cents: number): number => Math.ceil(cents);\nexport const fee = 2;\n';

/** The refunds keeper's answer on its first clause, per check: a state and why. */
type Verdict = readonly [State, string];

/** Input of `buildFixScene`. `verdicts` are the keeper's answers, one per check, and `suite` the suite's, one per run. */
type BuildFixSceneInput = {
  readonly context: TestContext;
  readonly outcomes: readonly AgentOutcome[];
  readonly suite?: readonly boolean[];
  readonly verdicts: readonly Verdict[];
};

/** A scene: the context to pass, the targets, and what the fakes saw. */
type FixScene = Emitter & {
  readonly agent: FakeAgent;
  readonly checked: readonly (readonly Edit[])[];
  readonly fixContext: FixContext;
  readonly root: string;
  readonly suiteRuns: readonly (readonly Edit[])[];
  readonly targets: readonly FixTarget[];
};

type BuildScriptedKeeperInput = { readonly verdicts: readonly Verdict[] };
type BuildScriptedSuiteInput = { readonly answers: Option.Option<readonly boolean[]> };

type CheckInput = Parameters<Keeper['check']>[0];

const UNUSED = { kind: 'no_model', message: 'unused' } as const;

/** The keeper jobs the fix loop never calls. */
async function refuseJob(): Promise<typeof UNUSED> {
  return await Promise.resolve(UNUSED);
}

const CAP = buildClause({ sentence: 'A refund never exceeds its charge.', source: { type: 'observed' } });
const FEE = buildClause({ sentence: 'The fee is two cents.', source: { type: 'observed' } });
const REFUNDS_CONTRACT = buildLeadContract({ clauses: [CAP, FEE], governed: ['src/refunds.ts'] });
const TARGETS = [{ clause: CAP, contract: REFUNDS_CONTRACT, findings: [{ label: 'rounds up', line: 1, path: 'src/refunds.ts' }] }];
/** A second bug in `refunds`. */
export const FEE_TARGET = { clause: FEE, contract: REFUNDS_CONTRACT, findings: [{ label: 'not two', line: 2, path: 'src/refunds.ts' }] };

const OTHER_CLAUSE = buildClause({ sentence: 'Other is one.', source: { type: 'observed' } });
const OTHER_CONTRACT = buildLeadContract({ clauses: [OTHER_CLAUSE], governed: ['src/other.ts'], name: 'other' });

/** A bug in `other`, whose keeper no patch of `src/refunds.ts` asks. */
export const OTHER_TARGET = { clause: OTHER_CLAUSE, contract: OTHER_CONTRACT, findings: [{ label: 'not one', line: 1, path: 'src/other.ts' }] };

type Recorded<Value> = { readonly records: readonly (readonly Edit[])[]; readonly value: Value };

/** A keeper that answers its scripted verdict on the first clause, holds on the rest, and records each case's edits. */
function buildScriptedKeeper({ verdicts }: BuildScriptedKeeperInput): Recorded<Keeper> {
  const records: (readonly Edit[])[] = [];

  async function check({ tree }: CheckInput): Promise<readonly Decision[]> {
    const [state, why] = verdicts[records.length] ?? ['holds', 'fine'];

    const decisions: readonly Decision[] = [
      { clause: CAP.id, findings: [], state, why },
      { clause: FEE.id, findings: [], state: 'holds', why: 'fine' },
      { clause: OTHER_CLAUSE.id, findings: [], state: 'holds', why: 'fine' },
    ];

    records.push(tree.case?.edits ?? []);

    return await Promise.resolve(decisions);
  }

  return { records, value: { answer: refuseJob, check, maintain: refuseJob, sharpen: refuseJob } };
}

/** Input of `runSuite`: the input of the fix loop's `RunFixedSuite` port. */
type RunSuiteInput = RunFixedSuiteInput;

/** A suite that answers its scripted results in turn, passing once they run out, and records each run's edits. */
function buildScriptedSuite({ answers }: BuildScriptedSuiteInput): Recorded<RunFixedSuite> {
  const records: (readonly Edit[])[] = [];
  const script = Option.getOrUndefined(answers) ?? [];

  async function runSuite({ edits }: RunSuiteInput): Promise<SuiteRun> {
    const hasPassed = script[records.length] ?? true;

    records.push(edits);

    const run = String(records.length);

    return await Promise.resolve({ hasPassed, output: `suite run ${run}` });
  }

  return { records, value: runSuite };
}

type BuildFixContextInput = Pick<FixContext, 'root' | 'runAgent' | 'runSuite'> & { readonly keeper: Keeper };

/** The fix context of the scene: both contracts, one keeper for every contract, and a read tool for read and run. */
function buildFixContext({ keeper, root, runAgent, runSuite }: BuildFixContextInput): FixContext {
  const { read } = buildReadTool();

  function readKeeper(): Keeper {
    return keeper;
  }

  return { contracts: [REFUNDS_CONTRACT, OTHER_CONTRACT], model: 'lead/model', read, readKeeper, root, run: read, runAgent, runSuite };
}

/** Builds the scene. Only `refunds` governs `src/refunds.ts`, so it is the only affected contract. */
export async function buildFixScene({ context, outcomes, suite, verdicts }: BuildFixSceneInput): Promise<FixScene> {
  const root = await makeProject({ context, files: { 'src/other.ts': 'export const other = 1;\n', 'src/refunds.ts': REFUNDS } });
  const keeper = buildScriptedKeeper({ verdicts });
  const given = Option.fromUndefinedOr(suite);
  const scripted = buildScriptedSuite({ answers: given });
  const runSuite = Option.as(given, scripted.value);
  const agent = buildFakeAgent({ outcomes });
  const fixContext = buildFixContext({ keeper: keeper.value, root, runAgent: agent.runAgent, runSuite });
  const emitter = buildEmitter();

  return { ...emitter, agent, checked: keeper.records, fixContext, root, suiteRuns: scripted.records, targets: TARGETS };
}
