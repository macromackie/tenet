/** `tenet check`: diff-based selection, cached verdict reuse, and in-process `check` job execution. */
import { Option, Result } from 'effect';
import type { ClauseSelection, Request } from '../../protocol/index.mts';
import type { Failure, Report } from '../../report/index.mts';
import { closeJobReport, finishReport, readProjectVerdicts, type Verdicts } from '../close/index.mts';
import { buildContextReport, type ProjectContext } from '../context/index.mts';
import { createFold } from '../fold/index.mts';
import { runEngineJob } from '../run-engine-job.mts';
import { selectContracts, type Selection } from '../selection/index.mts';
import type { ProgressSink } from '../types.mts';
import { listPendingClauses } from './list-pending-clauses.mts';

const SHORT_COMMIT = 8;

/** Input of `runCheckCommand`. */
type RunCheckInput = Readonly<{
  context: ProjectContext;
  includeAll: boolean;
  signal: AbortSignal;
  sink: ProgressSink;
  targets: readonly string[];
}>;

type ExecuteCheckInput = RunCheckInput & Readonly<{ report: Report }>;
type ExplainUncoveredInput = Readonly<{ selection: Selection; targets: readonly string[] }>;

type AddUncoveredInput = Readonly<{
  contractCount: number;
  report: Report;
  selection: Selection;
  targets: readonly string[];
}>;

type BuildCheckRequestInput = Readonly<{
  context: ProjectContext;
  pendingClauses: ReadonlyMap<string, readonly string[]>;
  selection: Selection;
}>;

type RunPendingCheckInput = Readonly<{
  context: ProjectContext;
  report: Report;
  selection: Selection;
  signal: AbortSignal;
  sink: ProgressSink;
  verdicts: Verdicts;
}>;

function explainUncovered({ selection, targets }: ExplainUncoveredInput): Option.Option<string> {
  if (Option.isNone(selection.base) || selection.names.size > 0) {
    return Option.none();
  }

  if (selection.changed.length === 0) {
    const short = selection.base.value.slice(0, SHORT_COMMIT);
    const quoted = JSON.stringify(short);

    return Option.some(`No file changed since the base commit ${quoted}, so this check covered no contract.`);
  }

  if (targets.length === 0) {
    return Option.some('No changed file is governed by a contract, so this check covered no contract.');
  }

  return Option.some('No changed file is governed by a contract under the given path, so this check covered no contract.');
}

function addUncoveredNotice({ contractCount, report, selection, targets }: AddUncoveredInput): Report {
  if (contractCount === 0) {
    return report;
  }

  const uncovered = explainUncovered({ selection, targets });

  if (Option.isNone(uncovered)) {
    return report;
  }

  const step = { command: 'tenet check --all', why: '--all covers the whole repository.' };

  return { ...report, next: [...report.next, step], notices: [...report.notices, uncovered.value] };
}

function buildCheckRequest({ context, pendingClauses, selection }: BuildCheckRequestInput): Request<'check'> {
  const contracts = context.loaded.contracts.filter((contract) => pendingClauses.has(contract.name));
  // ast-grep-ignore: object-from-entries-typescript -- The protocol request keeps ClauseSelection as a plain object.
  const clauses: ClauseSelection = Object.fromEntries(pendingClauses);
  const base = Option.getOrNull(selection.base);

  return {
    contracts,
    job: 'check',
    payload: { base, changed: selection.changed, clauses },
    protocol: 1,
    root: context.project.root,
    settings: context.settings,
    state_dir: context.project.state.path,
  };
}

async function runPendingAndClose({
  context,
  report,
  selection,
  signal,
  sink,
  verdicts,
}: RunPendingCheckInput): Promise<Result.Result<Report, Failure>> {
  const pendingResult = await listPendingClauses({ context, selection, verdicts });

  if (Result.isFailure(pendingResult)) {
    return Result.fail(pendingResult.failure);
  }

  const fold = createFold({ command: 'check', context, loaded: context.loaded });

  if (pendingResult.success.size > 0) {
    const request = buildCheckRequest({ context, pendingClauses: pendingResult.success, selection });

    await runEngineJob({ fold, request, signal, sink });
  }

  return await closeJobReport({
    fold,
    missing: { kind: 'unverified', reason: 'keeper_error' },
    names: selection.names,
    report,
    verdicts,
  });
}

async function executeCheck({
  context,
  includeAll,
  report,
  signal,
  sink,
  targets,
}: ExecuteCheckInput): Promise<Result.Result<Report, Failure>> {
  const { loaded } = context;
  const selectionResult = await selectContracts({ context, includeAll, loaded, targets });

  if (Result.isFailure(selectionResult)) {
    return Result.fail(selectionResult.failure);
  }

  const selection = selectionResult.success;
  const workingReport = addUncoveredNotice({ contractCount: loaded.contracts.length, report, selection, targets });
  const verdictsResult = await readProjectVerdicts({ context });

  if (Result.isFailure(verdictsResult)) {
    return Result.fail(verdictsResult.failure);
  }

  return await runPendingAndClose({
    context,
    report: workingReport,
    selection,
    signal,
    sink,
    verdicts: verdictsResult.success,
  });
}

/** Runs `tenet check [targets]`: decides every clause of the selected contracts, reusing cached verdicts first. */
export async function runCheckCommand(input: RunCheckInput): Promise<Report> {
  const startedMs = Date.now();
  const report = buildContextReport({ command: 'check', context: input.context });
  const outcome = await executeCheck({ ...input, report });

  return finishReport({ outcome, report, startedMs });
}
