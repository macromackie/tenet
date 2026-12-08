/** `tenet require "sentence" [path]`: adds a stated clause to the right contract or starts a new one. */
import { Option, Result } from 'effect';
import type { Request } from '../../protocol/index.mts';
import type { Failure, Report } from '../../report/index.mts';
import { finishReport, type ReportedJob, runReportedJob } from '../close/index.mts';
import { buildContextReport, type ProjectContext, resolveRelativePath } from '../context/index.mts';
import { buildFailure } from '../failure/index.mts';
import type { ProgressSink } from '../types.mts';

/** Input of `runRequireCommand`. */
type RunRequireInput = Readonly<{
  context: ProjectContext;
  path?: string;
  sentence: string;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

type ResolveOptionalPathInput = Readonly<{ context: ProjectContext; path?: string }>;
type BuildRequireJobInput = Readonly<{ context: ProjectContext; resolved: Option.Option<string>; sentence: string }>;

type BuildOutsideInput = Readonly<{ path: string; root: string }>;
type ResolveTargetPathInput = Readonly<{ context: ProjectContext; path: Option.Option<string> }>;

function buildOutsideFailure({ path, root }: BuildOutsideInput): Failure {
  const quotedArg = JSON.stringify(path);
  const quotedRoot = JSON.stringify(root);
  const message = `The path ${quotedArg} is outside the project at ${quotedRoot}.`;

  return buildFailure({ code: 'target', help: 'Name a path inside the project.', message });
}

function resolveOptionalPath({ context, path }: ResolveOptionalPathInput): Result.Result<Option.Option<string>, Failure> {
  if (path === undefined) {
    const none = Option.none<string>();

    return Result.succeed(none);
  }

  const found = resolveRelativePath({ argument: path, context });

  if (Option.isSome(found)) {
    return Result.succeed(found);
  }

  const failure = buildOutsideFailure({ path, root: context.project.root });

  return Result.fail(failure);
}

function buildRequireJob({ context, resolved, sentence }: BuildRequireJobInput): ReportedJob {
  const resolvedOrNull = Option.getOrNull(resolved);

  const request: Request<'require'> = {
    contracts: context.loaded.contracts,
    job: 'require',
    payload: {
      by: context.environment.person ?? '',
      on: context.environment.today,
      path: resolvedOrNull,
      sentence,
    },
    protocol: 1,
    root: context.project.root,
    settings: context.settings,
    state_dir: context.project.state.path,
  };

  return { command: 'require', coveredNames: new Set(), names: new Set(), request };
}

function resolveTargetPath({ context, path }: ResolveTargetPathInput): Result.Result<Option.Option<string>, Failure> {
  if (Option.isNone(path)) {
    return resolveOptionalPath({ context });
  }

  return resolveOptionalPath({ context, path: path.value });
}

/** Runs `tenet require "sentence" [path]`. */
export async function runRequireCommand({
  context,
  path,
  sentence,
  signal,
  sink,
}: RunRequireInput): Promise<Report> {
  const startedMs = Date.now();
  const report = buildContextReport({ command: 'require', context });
  const pathOption = Option.fromUndefinedOr(path);
  const resolved = resolveTargetPath({ context, path: pathOption });

  if (Result.isFailure(resolved)) {
    const failed = Result.fail(resolved.failure);

    return finishReport({ outcome: failed, report, startedMs });
  }

  const job = buildRequireJob({ context, resolved: resolved.success, sentence });
  const outcome = await runReportedJob({ context, job, report, signal, sink });

  return finishReport({ outcome, report, startedMs });
}
