/** `tenet scan [paths]` and `tenet improve [paths]`: survey commands with updated rates. */
import { Option, Result } from 'effect';
import type { Request } from '../../protocol/index.mts';
import type { Change, Failure, Report, Summary } from '../../report/index.mts';
import { finishReport, type ReportedJob, runReportedJob } from '../close/index.mts';
import { computeRates, type Rates } from '../compute-rates.mts';
import {
  buildContextReport,
  type ProjectContext,
  reloadProjectContracts,
  resolveRelativePath,
} from '../context/index.mts';
import { buildDocumentFailure, buildFailure } from '../failure/index.mts';
import { isUnderPath } from '../selection/index.mts';
import type { ProgressSink } from '../types.mts';

/** Input of `runSurveyCommand`. */
type RunSurveyInput = Readonly<{
  command: 'improve' | 'scan';
  context: ProjectContext;
  includeAll: boolean;
  paths: readonly string[];
  signal: AbortSignal;
  sink: ProgressSink;
  synced: readonly Change[];
}>;

type ExecuteSurveyInput = Readonly<{
  command: 'improve' | 'scan';
  context: ProjectContext;
  includeAll: boolean;
  paths: readonly string[];
  report: Report;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

type ResolveInsideInput = Readonly<{ argument: string; context: ProjectContext }>;
type ResolvePathsInput = Readonly<{ context: ProjectContext; includeAll: boolean; paths: readonly string[] }>;
type ListCoveredInput = Readonly<{ context: ProjectContext; paths: readonly string[] }>;

type BuildRequestInput = Readonly<{
  command: 'improve' | 'scan';
  context: ProjectContext;
  paths: readonly string[];
}>;

type AttachRatesInput = Readonly<{ context: ProjectContext; report: Report }>;
type ApplyRatesInput = Readonly<{ base: Summary; rates: Rates }>;
type PathsInput = Readonly<{ paths: readonly string[] }>;

function resolveInsideProject({ argument, context }: ResolveInsideInput): Result.Result<string, Failure> {
  const found = resolveRelativePath({ argument, context });

  if (Option.isSome(found)) {
    return Result.succeed(found.value);
  }

  const quotedArg = JSON.stringify(argument);
  const quotedRoot = JSON.stringify(context.project.root);
  const message = `The path ${quotedArg} is outside the project at ${quotedRoot}.`;

  const failure = buildFailure({
    code: 'target',
    help: 'Name a path inside the project.',
    message,
  });

  return Result.fail(failure);
}

function pickRawPaths({ paths }: PathsInput): readonly string[] {
  if (paths.length === 0) {
    return ['.'];
  }

  return paths;
}

function resolveSurveyPaths({ context, includeAll, paths }: ResolvePathsInput): Result.Result<readonly string[], Failure> {
  if (includeAll) {
    return Result.succeed(['.']);
  }

  const rawPaths = pickRawPaths({ paths });
  const chosen: string[] = [];

  for (const path of rawPaths) {
    const resolved = resolveInsideProject({ argument: path, context });

    if (Result.isFailure(resolved)) {
      return Result.fail(resolved.failure);
    }

    chosen.push(resolved.success);
  }

  return Result.succeed(chosen);
}

function listCoveredContracts({ context, paths }: ListCoveredInput): ReadonlySet<string> {
  const covered = context.loaded.contracts
    .filter((contract) => contract.governed.some((file) => paths.some((path) => isUnderPath({ file, path }))))
    .map((contract) => contract.name);

  return new Set(covered);
}

function buildSurveyRequest({ command, context, paths }: BuildRequestInput): Request<'improve'> | Request<'scan'> {
  const payload = { files: context.loaded.files, paths };

  const common = {
    contracts: context.loaded.contracts,
    payload,
    protocol: 1 as const,
    root: context.project.root,
    settings: context.settings,
    state_dir: context.project.state.path,
  };

  if (command === 'improve') {
    return { ...common, job: 'improve' };
  }

  return { ...common, job: 'scan' };
}

type AttachCatchInput = Readonly<{ base: Summary; catchRate: Option.Option<number> }>;

function attachCatch({ base, catchRate }: AttachCatchInput): Summary {
  if (Option.isSome(catchRate)) {
    return { ...base, catch_rate: catchRate.value };
  }

  return base;
}

function applyRatesToSummary({ base, rates }: ApplyRatesInput): Summary {
  const withCatch = attachCatch({ base, catchRate: rates.catchRate });

  if (Option.isSome(rates.scriptShare)) {
    return { ...withCatch, script_share: rates.scriptShare.value };
  }

  return withCatch;
}

async function attachRates({ context, report }: AttachRatesInput): Promise<Result.Result<Report, Failure>> {
  const afterResult = await reloadProjectContracts({ context });

  if (Result.isFailure(afterResult)) {
    const failure = buildDocumentFailure({ problem: afterResult.failure });

    return Result.fail(failure);
  }

  const ratesResult = await computeRates({ loaded: afterResult.success, root: context.project.root });

  if (Result.isFailure(ratesResult)) {
    const failure = buildDocumentFailure({ problem: ratesResult.failure });

    return Result.fail(failure);
  }

  const summary = applyRatesToSummary({ base: report.summary, rates: ratesResult.success });

  return Result.succeed({ ...report, summary });
}

async function executeSurvey({
  command,
  context,
  includeAll,
  paths,
  report,
  signal,
  sink,
}: ExecuteSurveyInput): Promise<Result.Result<Report, Failure>> {
  const chosenResult = resolveSurveyPaths({ context, includeAll, paths });

  if (Result.isFailure(chosenResult)) {
    return Result.fail(chosenResult.failure);
  }

  const coveredNames = listCoveredContracts({ context, paths: chosenResult.success });
  const request = buildSurveyRequest({ command, context, paths: chosenResult.success });
  const job: ReportedJob = { command, coveredNames, names: new Set(), request };
  const reported = await runReportedJob({ context, job, report, signal, sink });

  if (Result.isFailure(reported)) {
    return Result.fail(reported.failure);
  }

  return await attachRates({ context, report: reported.success });
}

/** Runs `tenet scan [paths]` or `tenet improve [paths]` and attaches updated catch-rate and script-share metrics. */
export async function runSurveyCommand({
  command,
  context,
  includeAll,
  paths,
  signal,
  sink,
  synced,
}: RunSurveyInput): Promise<Report> {
  const startedMs = Date.now();
  const base = buildContextReport({ command, context });
  const report: Report = { ...base, changes: [...synced] };
  const outcome = await executeSurvey({ command, context, includeAll, paths, report, signal, sink });

  return finishReport({ outcome, report, startedMs });
}
