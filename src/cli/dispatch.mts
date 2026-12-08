/** Dispatches one parsed CLI verb to the engine operations, managing live progress and interactive review. */
import { Option } from 'effect';
import type { Report } from '../report/index.mts';
import type { Environment } from './environment/index.mts';
import { createLiveLine } from './live.mts';
import type { EngineOperations, ProgressSink } from './operations.mts';
import type { CliStreams } from './output.mts';
import { type Invocation, readInvocationValue, readInvocationValues } from './parser/index.mts';
import { runReviewVerb } from './run-review.mts';

/** Outcome of running a verb against opened engine operations. */
type VerbOutcome = Readonly<{
  isInterrupted: boolean;
  report: Report;
}>;

/** Input of `executeVerb`. */
type ExecuteVerbInput = Readonly<{
  environment: Environment;
  invocation: Invocation;
  operations: EngineOperations;
  signal: AbortSignal;
  streams: CliStreams;
}>;

type RunWorkInput = Readonly<{
  invocation: Invocation;
  operations: EngineOperations;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

async function runAskWork({ invocation, operations, signal, sink }: RunWorkInput): Promise<Report> {
  const rawContract = readInvocationValue({ invocation, name: 'contract' });
  const contract = Option.getOrElse(rawContract, () => '');
  const question = readInvocationValue({ invocation, name: 'question' });

  if (Option.isSome(question)) {
    return await operations.runAsk({ contract, question: question.value, signal, sink });
  }

  return await operations.runAsk({ contract, signal, sink });
}

async function runFixWork({ invocation, operations, signal, sink }: RunWorkInput): Promise<Report> {
  const target = readInvocationValue({ invocation, name: 'target' });

  if (Option.isSome(target)) {
    return await operations.runFix({ signal, sink, target: target.value });
  }

  return await operations.runFix({ signal, sink });
}

async function runRequireWork({ invocation, operations, signal, sink }: RunWorkInput): Promise<Report> {
  const rawSentence = readInvocationValue({ invocation, name: 'sentence' });
  const sentence = Option.getOrElse(rawSentence, () => '');
  const path = readInvocationValue({ invocation, name: 'path' });

  if (Option.isSome(path)) {
    return await operations.require({ path: path.value, sentence, signal, sink });
  }

  return await operations.require({ sentence, signal, sink });
}

async function runCheckWork({ invocation, operations, signal, sink }: RunWorkInput): Promise<Report> {
  const targets = readInvocationValues({ invocation, name: 'target' });

  return await operations.check({
    includeAll: invocation.flags.includeAll,
    signal,
    sink,
    targets,
  });
}

async function runPathWork({ invocation, operations, signal, sink }: RunWorkInput): Promise<Report> {
  const paths = readInvocationValues({ invocation, name: 'path' });
  const { includeAll } = invocation.flags;

  if (invocation.verb === 'improve') {
    return await operations.runImprove({ includeAll, paths, signal, sink });
  }

  return await operations.scan({ includeAll, paths, signal, sink });
}

async function runWork(input: RunWorkInput): Promise<Report> {
  switch (input.invocation.verb) {
    case 'ask': {
      return await runAskWork(input);
    }
    case 'check': {
      return await runCheckWork(input);
    }
    case 'fix': {
      return await runFixWork(input);
    }
    case 'improve':
    case 'scan': {
      return await runPathWork(input);
    }
    case 'require': {
      return await runRequireWork(input);
    }
    case 'home': {
      return await input.operations.runHome();
    }
    case 'review': {
      return await input.operations.listQuestions();
    }
  }
}

/** Runs one parsed CLI verb against `operations` and returns its report and interrupt status. */
export async function executeVerb({
  environment,
  invocation,
  operations,
  signal,
  streams,
}: ExecuteVerbInput): Promise<VerbOutcome> {
  if (invocation.verb === 'home') {
    return { isInterrupted: false, report: await operations.runHome() };
  }

  if (invocation.verb === 'review') {
    return await runReviewVerb({ environment, invocation, operations, signal, streams });
  }

  const isEnabled = streams.terminals.isStderrTerminal && !environment.screen.isDumbTerminal;
  const live = createLiveLine({ isEnabled, width: streams.terminals.width, writer: streams.error });

  try {
    const report = await runWork({ invocation, operations, signal, sink: live.sink });

    return { isInterrupted: signal.aborted, report };
  } finally {
    live.clear();
  }
}
