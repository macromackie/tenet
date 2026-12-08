/** In-memory `OpenOperations` and `EngineOperations` test double recording calls and scripting reports. */
import { Effect, Option } from 'effect';
import type {
  EngineOperations,
  OpenEngineInput,
  OpenOperations,
  ProgressSink,
} from 'tenet/cli';
import { type Command, NO_SOURCES, type Report, type SourceLines } from 'tenet/report';
import { buildBaseReport } from './build-base-report.mts';

/** Mutable log observed by tests after running a CLI command against the double. */
export type DoubleLog = Readonly<{
  calls: readonly string[];
  isCancelled: boolean;
  opened: Option.Option<OpenEngineInput>;
}>;

/** Input of `createDouble`. */
type CreateDoubleInput = Readonly<{
  progress?: readonly string[];
  reports?: ReadonlyMap<string, Report>;
  shouldWaitForCancel?: boolean;
}>;

/** Test double bundle exposing `open` and `readLog`. */
export type DoubleHandle = Readonly<{
  open: OpenOperations;
  readLog: () => DoubleLog;
}>;

type ReplayInput = Readonly<{
  command: Command;
  name: string;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

type ReadReportInput = Readonly<{ command: Command; name: string }>;
type RecordCallInput = Readonly<{ call: string }>;
type ReplayFn = (input: ReplayInput) => Promise<Report>;
type ReadReportFn = (input: ReadReportInput) => Report;
type RecordCallFn = (input: RecordCallInput) => void;

type BuildOpsInput = Readonly<{
  readReport: ReadReportFn;
  record: RecordCallFn;
  replay: ReplayFn;
}>;

type FormatOptionalInput = Readonly<{ value: Option.Option<string> }>;
type WaitAbortInput = Readonly<{ signal: AbortSignal }>;

type DoubleState = {
  calls: readonly string[];
  isCancelled: boolean;
  opened: Option.Option<OpenEngineInput>;
  readonly progress: readonly string[];
  readonly reports: ReadonlyMap<string, Report>;
  readonly shouldWaitForCancel: boolean;
};

function formatOptional({ value }: FormatOptionalInput): string {
  if (Option.isNone(value)) {
    return 'None';
  }

  return `Some(${JSON.stringify(value.value)})`;
}

async function waitForAbort({ signal }: WaitAbortInput): Promise<void> {
  if (signal.aborted) {
    return;
  }

  const waiting = Effect.callback<boolean>((resume) => {
    const cleanup = new AbortController();

    signal.addEventListener(
      'abort',
      () => {
        const done = Effect.succeed(true);

        resume(done);
      },
      { once: true, signal: cleanup.signal },
    );

    return Effect.sync(() => {
      cleanup.abort();
    });
  });

  await Effect.runPromise(waiting);
}

async function readNoSources(): Promise<SourceLines> {
  return NO_SOURCES;
}

function buildQueryOperations({ readReport, record, replay }: BuildOpsInput): Pick<
  EngineOperations,
  'answer' | 'listQuestions' | 'readSources' | 'runAsk' | 'runFix' | 'runHome'
> {
  async function answer(params: Readonly<{ key: string; question: string; signal: AbortSignal; sink: ProgressSink }>): Promise<Report> {
    record({ call: `answer ${params.question} ${params.key}` });

    const base = await replay({ command: 'review', name: 'answer', signal: params.signal, sink: params.sink });

    const added = {
      action: 'updated' as const,
      path: 'packages/api/.contracts/api/CONTRACT.md',
      what: `answered ${params.question} with ${params.key}`,
    };

    return { ...base, changes: [...base.changes, added] };
  }

  async function listQuestions(): Promise<Report> {
    record({ call: 'questions' });

    return readReport({ command: 'review', name: 'questions' });
  }

  async function runAsk(params: Readonly<{ contract: string; question?: string; signal: AbortSignal; sink: ProgressSink }>): Promise<Report> {
    const value = Option.fromNullishOr(params.question);
    const formatted = formatOptional({ value });

    record({ call: `ask ${params.contract} ${formatted}` });

    return await replay({ command: 'ask', name: 'ask', signal: params.signal, sink: params.sink });
  }

  async function runFix(params: Readonly<{ signal: AbortSignal; sink: ProgressSink; target?: string }>): Promise<Report> {
    const value = Option.fromNullishOr(params.target);
    const formatted = formatOptional({ value });

    record({ call: `fix ${formatted}` });

    return await replay({ command: 'fix', name: 'fix', signal: params.signal, sink: params.sink });
  }

  async function runHome(): Promise<Report> {
    record({ call: 'home' });

    return readReport({ command: 'home', name: 'home' });
  }

  return { answer, listQuestions, readSources: readNoSources, runAsk, runFix, runHome };
}

function buildWorkOperations({ record, replay }: BuildOpsInput): Pick<
  EngineOperations,
  'check' | 'require' | 'runImprove' | 'scan'
> {
  async function check(params: Readonly<{ includeAll: boolean; signal: AbortSignal; sink: ProgressSink; targets: readonly string[] }>): Promise<Report> {
    const targets = JSON.stringify(params.targets);
    const allFlag = String(params.includeAll);

    record({ call: `check ${targets} all=${allFlag}` });

    return await replay({ command: 'check', name: 'check', signal: params.signal, sink: params.sink });
  }

  async function requireClause(params: Readonly<{ path?: string; sentence: string; signal: AbortSignal; sink: ProgressSink }>): Promise<Report> {
    const value = Option.fromNullishOr(params.path);
    const formatted = formatOptional({ value });
    const sentence = JSON.stringify(params.sentence);

    record({ call: `require ${sentence} ${formatted}` });

    return await replay({ command: 'require', name: 'require', signal: params.signal, sink: params.sink });
  }

  async function runImprove(params: Readonly<{ includeAll: boolean; paths: readonly string[]; signal: AbortSignal; sink: ProgressSink }>): Promise<Report> {
    const paths = JSON.stringify(params.paths);
    const allFlag = String(params.includeAll);

    record({ call: `improve ${paths} all=${allFlag}` });

    return await replay({ command: 'improve', name: 'improve', signal: params.signal, sink: params.sink });
  }

  async function scan(params: Readonly<{ includeAll: boolean; paths: readonly string[]; signal: AbortSignal; sink: ProgressSink }>): Promise<Report> {
    const paths = JSON.stringify(params.paths);
    const allFlag = String(params.includeAll);

    record({ call: `scan ${paths} all=${allFlag}` });

    return await replay({ command: 'scan', name: 'scan', signal: params.signal, sink: params.sink });
  }

  return { check, require: requireClause, runImprove, scan };
}

function createInitialState({
  progress = [],
  reports = new Map<string, Report>(),
  shouldWaitForCancel = false,
}: CreateDoubleInput): DoubleState {
  return {
    calls: [],
    isCancelled: false,
    opened: Option.none(),
    progress,
    reports,
    shouldWaitForCancel,
  };
}

/** Creates an in-memory `OpenOperations` double with scripted reports, progress, and call logging. */
export function createDouble(input: CreateDoubleInput): DoubleHandle {
  const state = createInitialState(input);

  function record({ call }: RecordCallInput): void {
    state.calls = [...state.calls, call];
  }

  function readReport({ command, name }: ReadReportInput): Report {
    const scripted = state.reports.get(name);

    if (scripted !== undefined) {
      return scripted;
    }

    return buildBaseReport({ command });
  }

  async function replay({ command, name, signal, sink }: ReplayInput): Promise<Report> {
    for (const line of state.progress) {
      sink({ text: line });
    }

    if (state.shouldWaitForCancel) {
      await waitForAbort({ signal });

      state.isCancelled = true;
    }

    return readReport({ command, name });
  }

  async function open(openInput: OpenEngineInput): Promise<EngineOperations> {
    state.opened = Option.some(openInput);

    return {
      ...buildQueryOperations({ readReport, record, replay }),
      ...buildWorkOperations({ readReport, record, replay }),
    };
  }

  function readLog(): DoubleLog {
    return { calls: [...state.calls], isCancelled: state.isCancelled, opened: state.opened };
  }

  return { open, readLog };
}
