/** A fake keeper and a fake examiner that answer from a script and record every call. No model is called. */
import type { AppointInput, Examiner, JudgeInput, Models, ReadSecondInput, WriteClauseCasesInput } from 'tenet/jobs';
import type {
  AgentFailure,
  AgentInput,
  Answer,
  CasesFile,
  Contract,
  Decision,
  Emit,
  FailedDecision,
  Keeper,
  Maintenance,
  ProposedCheck,
  Question,
  RunAgent,
  SecondReading,
} from 'tenet/protocol';
import { buildFakeBudget } from './build-fake-budget.mts';

/** Input of the keeper's `check`. */
export type KeeperCheckInput = Parameters<Keeper['check']>[0];

/** Input of the keeper's `sharpen`. */
export type KeeperSharpenInput = Parameters<Keeper['sharpen']>[0];

/** Input of the keeper's `answer`. */
type KeeperAnswerInput = Parameters<Keeper['answer']>[0];

/** The checks a fake keeper proposes. */
type Proposed = readonly ProposedCheck[];

/** What the fakes answer. Each field left out answers with nothing useful. */
export type FakeScript = {
  readonly answer?: Answer | AgentFailure;
  /** The run's dollar budget, which every fake job's cost spends. Left out, there is no limit. */
  readonly budgetUsd?: number;
  readonly cases?: CasesFile | AgentFailure;
  /** The cost each examiner `writeCases` job spends. */
  readonly casesCostUsd?: number;
  readonly check?: (input: KeeperCheckInput) => readonly (Decision | FailedDecision)[];
  /** The cost each keeper `check` job reports through the metered agent runtime. */
  readonly checkCostUsd?: number;
  readonly isSpent?: boolean;
  /** The checks the keeper proposes on each `sharpen`, after writing their files when the test makes it. */
  readonly listChecks?: (input: KeeperSharpenInput) => Proposed | Promise<Proposed>;
  /** A question the keeper raises on each `sharpen`, as its `raise` tool would. */
  readonly raised?: Question;
  /** The cases the examiner writes for each clause, in place of `cases`. */
  readonly readCases?: (input: WriteClauseCasesInput) => CasesFile;
  readonly second?: SecondReading | AgentFailure;
  /** The cost each keeper `sharpen` job spends. */
  readonly sharpenCostUsd?: number;
  /** The budget counts as spent once the keepers have been asked this many `check` jobs. */
  readonly spentAfterChecks?: number;
  /** What the keeper's `maintain` updates, after writing its files when the test makes it. None fails the job. */
  readonly writeMaintenance?: () => Promise<Maintenance>;
};

/** Every call the fakes received, filled as the calls come. */
export class FakeCalls {
  readonly #answer: KeeperAnswerInput[] = [];
  readonly #check: KeeperCheckInput[] = [];
  readonly #judge: JudgeInput[] = [];
  readonly #readSecond: ReadSecondInput[] = [];
  readonly #sharpen: KeeperSharpenInput[] = [];
  readonly #writeCases: WriteClauseCasesInput[] = [];

  /** The keeper's `answer` calls. */
  get answer(): readonly KeeperAnswerInput[] {
    return this.#answer;
  }

  /** The keeper's `check` calls. */
  get check(): readonly KeeperCheckInput[] {
    return this.#check;
  }

  /** The examiner's readings of the lead's candidates. */
  get judge(): readonly JudgeInput[] {
    return this.#judge;
  }

  /** The examiner's second readings. */
  get readSecond(): readonly ReadSecondInput[] {
    return this.#readSecond;
  }

  /** The keeper's `sharpen` calls. */
  get sharpen(): readonly KeeperSharpenInput[] {
    return this.#sharpen;
  }

  /** The examiner's `writeCases` calls. */
  get writeCases(): readonly WriteClauseCasesInput[] {
    return this.#writeCases;
  }

  /** Records an `answer` call. */
  addAnswer(input: KeeperAnswerInput): void {
    this.#answer.push(input);
  }

  /** Records a `check` call. */
  addCheck(input: KeeperCheckInput): void {
    this.#check.push(input);
  }

  /** Records a reading of a lead's candidate. */
  addJudge(input: JudgeInput): void {
    this.#judge.push(input);
  }

  /** Records a second reading. */
  addReadSecond(input: ReadSecondInput): void {
    this.#readSecond.push(input);
  }

  /** Records a `sharpen` call. */
  addSharpen(input: KeeperSharpenInput): void {
    this.#sharpen.push(input);
  }

  /** Records a `writeCases` call. */
  addWriteCases(input: WriteClauseCasesInput): void {
    this.#writeCases.push(input);
  }
}

/**
 * Input of `buildFakeModels`. `wrapAgent` is the meter's wrapper, so a fake job's cost reaches the clause. `emit` is
 * the keepers' routed emit, which a fake sharpen reports the check files it proposes through.
 */
type BuildFakeModelsInput = {
  readonly contracts: readonly Contract[];
  readonly emit: Emit;
  readonly script: FakeScript;
  readonly wrapAgent: (runAgent: RunAgent) => RunAgent;
};

/** The fake models and the calls they received. */
type FakeModels = { readonly calls: FakeCalls; readonly models: Models };

/** The failure of a fake with no scripted answer. */
const NO_SUBMISSION = { kind: 'no_submission', message: 'the fake has no answer' } as const satisfies AgentFailure;

/** Submits nothing. */
async function submitNothing(): Promise<unknown> {
  return await Promise.resolve({});
}

/** The agent job a fake `check` starts, so its cost goes through the meter. */
const CHECK_JOB = {
  conversation: 'keepers/fake',
  fork: true,
  instructions: '',
  job: 'check',
  message: '',
  model: 'keeper-model',
  role: 'keeper',
  submit: { description: '', execute: submitNothing, name: 'submit', parameters: {} },
  tools: [],
} as const satisfies AgentInput;

/** Input of `buildFakeKeeper`. `directory` is the folder of the keeper's contract. */
type BuildFakeKeeperInput = {
  /** Adds one fake job's cost to what the run spent and meters it. */
  readonly addCost: (costUsd: number) => Promise<void>;
  readonly calls: FakeCalls;
  readonly contractName: string;
  readonly directory: string;
  readonly emit: Emit;
  readonly script: FakeScript;
};

/**
 * The fake keeper. Its `check`, `sharpen`, and `maintain` jobs report costs and written files.
 */
function buildFakeKeeper({ addCost, calls, contractName, directory, emit, script }: BuildFakeKeeperInput): Keeper {
  async function answer(input: KeeperAnswerInput): Promise<Answer | AgentFailure> {
    calls.addAnswer(input);

    return await Promise.resolve(script.answer ?? NO_SUBMISSION);
  }

  async function check(input: KeeperCheckInput): Promise<readonly Decision[]> {
    calls.addCheck(input);
    await addCost(script.checkCostUsd ?? 0);

    return script.check?.(input) ?? [];
  }

  function emitWrites(proposed: Proposed): void {
    const named = proposed.flatMap((each) => each.files);
    const files = new Set(named);

    for (const file of files) {
      emit({ event: 'wrote', path: `${directory}/assets/${file}` });
    }
  }

  async function runMaintain(): Promise<AgentFailure | Maintenance> {
    if (script.writeMaintenance === undefined) {
      return await Promise.resolve(NO_SUBMISSION);
    }

    const maintained = await script.writeMaintenance();

    emitWrites(maintained.checks);

    return maintained;
  }

  async function runSharpen(input: KeeperSharpenInput): Promise<readonly ProposedCheck[]> {
    calls.addSharpen(input);
    await addCost(script.sharpenCostUsd ?? 0);

    const proposed = (await script.listChecks?.(input)) ?? [];

    emitWrites(proposed);

    if (script.raised !== undefined) {
      emit({ contract: contractName, event: 'question', question: script.raised });
    }

    return await Promise.resolve(proposed);
  }

  return { answer, check, maintain: runMaintain, sharpen: runSharpen };
}

/** Input of `buildFakeExaminer`. */
type BuildFakeExaminerInput = Pick<BuildFakeKeeperInput, 'addCost' | 'calls' | 'script'>;

/** The fake examiner. */
function buildFakeExaminer({ addCost, calls, script }: BuildFakeExaminerInput): Examiner {
  async function judge(input: JudgeInput): Promise<SecondReading | AgentFailure> {
    calls.addJudge(input);

    return await Promise.resolve(script.second ?? NO_SUBMISSION);
  }

  async function readSecond(input: ReadSecondInput): Promise<SecondReading | AgentFailure> {
    calls.addReadSecond(input);

    return await Promise.resolve(script.second ?? NO_SUBMISSION);
  }

  async function writeCases(input: WriteClauseCasesInput): Promise<CasesFile | AgentFailure> {
    calls.addWriteCases(input);
    await addCost(script.casesCostUsd ?? 0);

    const written = script.readCases?.(input) ?? script.cases ?? NO_SUBMISSION;

    return await Promise.resolve(written);
  }

  return { judge, readSecond, writeCases };
}

/** Builds the fakes, with one fake keeper for each of `contracts` and for each contract appointed later. */
export function buildFakeModels({ contracts, emit, script, wrapAgent }: BuildFakeModelsInput): FakeModels {
  const calls = new FakeCalls();
  const { checkCostUsd = 0 } = script;

  function readChecks(): number {
    return calls.check.length;
  }

  const { addCost: addBudgetCost, budget } = buildFakeBudget({ ...script, readChecks });
  const runAgent = wrapAgent(async () => await Promise.resolve({ costUsd: checkCostUsd, submitted: {}, turns: 1 }));

  async function addCost(costUsd: number): Promise<void> {
    addBudgetCost(costUsd);

    if (costUsd <= 0) {
      return;
    }

    const metered = wrapAgent(async () => await Promise.resolve({ costUsd, submitted: {}, turns: 1 }));

    await metered(CHECK_JOB);
  }

  const examiner = buildFakeExaminer({ addCost, calls, script });

  function assignFakes(input: AppointInput): Models {
    const pairs = input.contracts.map((contract) => [contract.name, buildFakeKeeper({ addCost, calls, contractName: contract.name, directory: contract.dir, emit, script })] as const);
    const keepers = new Map(pairs);

    return { assignKeepers: assignFakes, budget, examiner, keepers, runAgent };
  }

  return { calls, models: assignFakes({ contracts }) };
}
