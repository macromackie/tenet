/** Opening a project into an `Engine` handle bound to a caller-supplied `JobRunner`. */
import { Option, Result } from 'effect';
import type { Change, Command, Report, SourceLines } from '../report/index.mts';
import {
  runAnswerCommand,
  runAskCommand,
  runCheckCommand,
  runFixCommand,
  runHomeCommand,
  runListQuestionsCommand,
  runRequireCommand,
  runSurveyCommand,
  syncProjectPacks,
} from './commands/index.mts';
import { buildBrokenReport, buildEmptyReport, type OpenedProject, openProjectContext, type ProjectContext } from './context/index.mts';
import { buildFailure } from './failure/index.mts';
import { readReportSources } from './read-report-sources.mts';
import type {
  AnswerInput,
  AskInput,
  CheckInput,
  Engine,
  FixInput,
  OpenEngineWithRunnerInput,
  ReadSourcesInput,
  RequireInput,
  SurveyInput,
} from './types.mts';

type OpenContextParams = Parameters<typeof openProjectContext>[0];
type NextProjectInput = Readonly<{ next: OpenedProject }>;
type StateStore = Readonly<{ readCurrent: () => OpenedProject; replaceCurrent: (input: NextProjectInput) => void }>;
type StoreOnlyInput = Readonly<{ store: StateStore }>;
type SignedStoreInput = Readonly<{ person: Option.Option<string>; store: StateStore }>;
type WriteMethodsInput = Readonly<{ contextInput: OpenContextParams; person: Option.Option<string>; store: StateStore }>;
type RefuseUnsignedInput = Readonly<{ command: Command; root: string }>;
type PersonOptionInput = Readonly<{ person: Option.Option<string> }>;
type OpenedInput = Readonly<{ opened: OpenedProject }>;
type InitialStoreInput = Readonly<{ initial: OpenedProject }>;
type ScanMethodInput = Readonly<{ contextInput: OpenContextParams; store: StateStore }>;
type SurveyAfterSyncInput = SurveyInput & ScanMethodInput & Readonly<{ synced: readonly Change[] }>;
type ReadyRunInput = Readonly<{ command: Command; run: (context: ProjectContext) => Promise<Report>; store: StateStore }>;
type SignedRunInput = ReadyRunInput & Readonly<{ person: Option.Option<string> }>;

function refuseUnsigned({ command, root }: RefuseUnsignedInput): Report {
  const base = buildEmptyReport({ command, root });

  const failure = buildFailure({
    code: 'no_git_name',
    help: 'Set it with git config user.name, then run the command again.',
    message: 'Tenet signs what you state or answer with your git name, and git has none.',
  });

  return { ...base, failure };
}

function isSigned({ person }: PersonOptionInput): boolean {
  return Option.isSome(person) && person.value.trim().length > 0;
}

function readOpenedRoot({ opened }: OpenedInput): string {
  if (opened.kind === 'ready') {
    return opened.project.root;
  }

  return opened.root;
}

async function runWithReadyProject({ command, run, store }: ReadyRunInput): Promise<Report> {
  const current = store.readCurrent();

  if (current.kind === 'broken') {
    return buildBrokenReport({ broken: current, command });
  }

  return await run(current);
}

async function runWithSignedProject({ command, person, run, store }: SignedRunInput): Promise<Report> {
  async function execute(context: ProjectContext): Promise<Report> {
    if (!isSigned({ person })) {
      return refuseUnsigned({ command, root: context.project.root });
    }

    return await run(context);
  }

  return await runWithReadyProject({ command, run: execute, store });
}

function buildContextInput(input: OpenEngineWithRunnerInput): OpenContextParams {
  if (input.budgetUsd === undefined) {
    return { environment: input.environment, isPrivate: input.isPrivate, runner: input.runner, start: input.start };
  }

  return {
    budgetUsd: input.budgetUsd,
    environment: input.environment,
    isPrivate: input.isPrivate,
    runner: input.runner,
    start: input.start,
  };
}

function createStateStore({ initial }: InitialStoreInput): StateStore {
  const slot: OpenedProject[] = [initial];

  function readCurrent(): OpenedProject {
    return slot[0] ?? initial;
  }

  function replaceCurrent({ next }: NextProjectInput): void {
    slot.splice(0, 1, next);
  }

  return { readCurrent, replaceCurrent };
}

async function runListOnContext(context: ProjectContext): Promise<Report> {
  return await runListQuestionsCommand({ context });
}

async function runHomeOnContext(context: ProjectContext): Promise<Report> {
  return await runHomeCommand({ context });
}

function buildQueryMethods({ store }: StoreOnlyInput): Pick<Engine, 'check' | 'listQuestions' | 'readSources' | 'runHome'> {
  async function check({ includeAll, signal, sink, targets }: CheckInput): Promise<Report> {
    async function run(context: ProjectContext): Promise<Report> {
      return await runCheckCommand({ context, includeAll, signal, sink, targets });
    }

    return await runWithReadyProject({ command: 'check', run, store });
  }

  async function listQuestions(): Promise<Report> {
    return await runWithReadyProject({ command: 'review', run: runListOnContext, store });
  }

  async function readSources({ report }: ReadSourcesInput): Promise<SourceLines> {
    const current = store.readCurrent();
    const root = readOpenedRoot({ opened: current });

    return await readReportSources({ report, root });
  }

  async function runHome(): Promise<Report> {
    return await runWithReadyProject({ command: 'home', run: runHomeOnContext, store });
  }

  return { check, listQuestions, readSources, runHome };
}

function buildDirectMethods({ store }: StoreOnlyInput): Pick<Engine, 'runAsk' | 'runFix' | 'runImprove'> {
  async function runAsk({ contract, question, signal, sink }: AskInput): Promise<Report> {
    async function run(context: ProjectContext): Promise<Report> {
      if (question === undefined) {
        return await runAskCommand({ context, contract, signal, sink });
      }

      return await runAskCommand({ context, contract, question, signal, sink });
    }

    return await runWithReadyProject({ command: 'ask', run, store });
  }

  async function runFix({ signal, sink, target }: FixInput): Promise<Report> {
    async function run(context: ProjectContext): Promise<Report> {
      if (target === undefined) {
        return await runFixCommand({ context, signal, sink });
      }

      return await runFixCommand({ context, signal, sink, target });
    }

    return await runWithReadyProject({ command: 'fix', run, store });
  }

  async function runImprove({ includeAll, paths, signal, sink }: SurveyInput): Promise<Report> {
    async function run(context: ProjectContext): Promise<Report> {
      return await runSurveyCommand({ command: 'improve', context, includeAll, paths, signal, sink, synced: [] });
    }

    return await runWithReadyProject({ command: 'improve', run, store });
  }

  return { runAsk, runFix, runImprove };
}

function buildSignedMethods({ person, store }: SignedStoreInput): Pick<Engine, 'answer' | 'require'> {
  async function answer({ key, question, signal, sink }: AnswerInput): Promise<Report> {
    async function run(context: ProjectContext): Promise<Report> {
      return await runAnswerCommand({ context, key, question, signal, sink });
    }

    return await runWithSignedProject({ command: 'review', person, run, store });
  }

  async function requireClause({ path, sentence, signal, sink }: RequireInput): Promise<Report> {
    async function run(context: ProjectContext): Promise<Report> {
      if (path === undefined) {
        return await runRequireCommand({ context, sentence, signal, sink });
      }

      return await runRequireCommand({ context, path, sentence, signal, sink });
    }

    return await runWithSignedProject({ command: 'require', person, run, store });
  }

  return { answer, require: requireClause };
}

async function runSurveyWithSynced({
  contextInput,
  includeAll,
  paths,
  signal,
  sink,
  store,
  synced,
}: SurveyAfterSyncInput): Promise<Report> {
  const reopened = await openProjectContext(contextInput);

  store.replaceCurrent({ next: reopened });

  if (reopened.kind === 'broken') {
    return buildBrokenReport({ broken: reopened, command: 'scan' });
  }

  return await runSurveyCommand({ command: 'scan', context: reopened, includeAll, paths, signal, sink, synced });
}

function buildScanMethod({ contextInput, store }: ScanMethodInput): Pick<Engine, 'scan'> {
  async function scan({ includeAll, paths, signal, sink }: SurveyInput): Promise<Report> {
    async function run(context: ProjectContext): Promise<Report> {
      const syncedResult = await syncProjectPacks({ context });

      if (Result.isFailure(syncedResult)) {
        return syncedResult.failure;
      }

      return await runSurveyWithSynced({ contextInput, includeAll, paths, signal, sink, store, synced: syncedResult.success });
    }

    return await runWithReadyProject({ command: 'scan', run, store });
  }

  return { scan };
}

function buildEngineHandle({ contextInput, person, store }: WriteMethodsInput): Engine {
  const queryMethods = buildQueryMethods({ store });
  const directMethods = buildDirectMethods({ store });
  const signedMethods = buildSignedMethods({ person, store });
  const scanMethod = buildScanMethod({ contextInput, store });

  return { ...queryMethods, ...directMethods, ...signedMethods, ...scanMethod };
}

/** Opens the project around `start` with a caller-supplied `JobRunner` (used by tests to inject fake runners). */
export async function openEngineWithRunner(input: OpenEngineWithRunnerInput): Promise<Engine> {
  const contextInput = buildContextInput(input);
  const initial = await openProjectContext(contextInput);
  const store = createStateStore({ initial });
  const person = Option.fromUndefinedOr(input.environment.person);

  return buildEngineHandle({ contextInput, person, store });
}
