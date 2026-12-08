/** `tenet ask <contract> [question]`: talks to a keeper without ever changing a contract. */
import { Option, Result } from 'effect';
import type { Contract } from '../../contracts/index.mts';
import type { Request } from '../../protocol/index.mts';
import type { Failure, Report } from '../../report/index.mts';
import { finishReport, type ReportedJob, runReportedJob } from '../close/index.mts';
import { buildContextReport, findContextContract, type ProjectContext } from '../context/index.mts';
import { buildFailure } from '../failure/index.mts';
import type { ProgressSink } from '../types.mts';

/** Input of `runAskCommand`. */
type RunAskInput = Readonly<{
  context: ProjectContext;
  contract: string;
  question?: string;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

type PickAskerInput = Readonly<{ isAttended: boolean }>;

type BuildAskJobInput = Readonly<{
  context: ProjectContext;
  found: Contract;
  question?: string;
}>;

function pickAsker({ isAttended }: PickAskerInput): 'agent' | 'person' {
  if (isAttended) {
    return 'person';
  }

  return 'agent';
}

function buildAskJob({ context, found, question }: BuildAskJobInput): ReportedJob {
  const asker = pickAsker({ isAttended: context.environment.isAttended });
  const questionOption = Option.fromUndefinedOr(question);
  const questionOrNull = Option.getOrNull(questionOption);

  const request: Request<'ask'> = {
    contracts: [found],
    job: 'ask',
    payload: { contract: found.name, from: asker, question: questionOrNull },
    protocol: 1,
    root: context.project.root,
    settings: context.settings,
    state_dir: context.project.state.path,
  };

  return { command: 'ask', coveredNames: new Set(), names: new Set([found.name]), request };
}

type MissingContractInput = Readonly<{ contract: string }>;
type OptionalAskJobInput = Readonly<{ context: ProjectContext; found: Contract; question: Option.Option<string> }>;

function buildMissingContractFailure({ contract }: MissingContractInput): Result.Result<Report, Failure> {
  const quoted = JSON.stringify(contract);
  const message = `No contract is named ${quoted}.`;

  const failure = buildFailure({
    code: 'unknown_contract',
    help: 'Run `tenet` to see the contracts and their names.',
    message,
  });

  return Result.fail(failure);
}

function buildOptionalAskJob({ context, found, question }: OptionalAskJobInput): ReportedJob {
  if (Option.isNone(question)) {
    return buildAskJob({ context, found });
  }

  return buildAskJob({ context, found, question: question.value });
}

/** Runs `tenet ask <contract> [question]`. Never changes a contract. */
export async function runAskCommand({
  context,
  contract,
  question,
  signal,
  sink,
}: RunAskInput): Promise<Report> {
  const startedMs = Date.now();
  const report = buildContextReport({ command: 'ask', context });
  const found = findContextContract({ context, name: contract });

  if (Option.isNone(found)) {
    const failed = buildMissingContractFailure({ contract });

    return finishReport({ outcome: failed, report, startedMs });
  }

  const questionOption = Option.fromUndefinedOr(question);
  const job = buildOptionalAskJob({ context, found: found.value, question: questionOption });

  const outcome = await runReportedJob({ context, job, report, signal, sink });

  return finishReport({ outcome, report, startedMs });
}
