/** Opening an engine and running `check`, `scan`, or `improve` with a fake runner and default `AbortController`. */
import { Option } from 'effect';
import type { Engine, EngineEnvironment, JobRunner } from 'tenet/engine';
import type { Event } from 'tenet/protocol';
import type { Report } from 'tenet/report';
import { createFakeRunner, type CreateFakeRunnerInput, type FakeRunnerHandler, type RecordedJobCall } from './create-fake-runner.mts';
import { openTestEngine, type OpenTestEngineInput } from './open-test-engine.mts';
import { createProgressRecorder } from './progress-recorder.mts';

/** Input of `runTestCheck`. */
type RunTestCheckInput = Readonly<{
  budgetUsd?: number;
  environment?: EngineEnvironment;
  events?: readonly Event[];
  handler?: FakeRunnerHandler;
  includeAll?: boolean;
  isPrivate?: boolean;
  mode?: 'check' | 'improve' | 'scan';
  paths?: readonly string[];
  root: string;
  targets?: readonly string[];
}>;

/** Result of `runTestCheck`. */
type TestCheckResult = Readonly<{
  calls: readonly RecordedJobCall[];
  engine: Engine;
  report: Report;
}>;

type BuildRunnerInput = Readonly<{ events: Option.Option<readonly Event[]>; handler: Option.Option<FakeRunnerHandler> }>;
type BuildEngineInput = Readonly<{ input: RunTestCheckInput; runner: JobRunner }>;
type ExecuteModeInput = Readonly<{ engine: Engine; input: RunTestCheckInput }>;

type AttachEventsInput = Readonly<{ events: Option.Option<readonly Event[]> }>;
type AttachBudgetInput = Readonly<{ base: OpenTestEngineInput; budgetUsd: Option.Option<number> }>;
type AttachEnvironmentInput = Readonly<{ base: OpenTestEngineInput; environment: Option.Option<EngineEnvironment> }>;

function attachEvents({ events }: AttachEventsInput): CreateFakeRunnerInput {
  if (Option.isSome(events)) {
    return { events: events.value };
  }

  return {};
}

function buildFakeInput({ events, handler }: BuildRunnerInput): CreateFakeRunnerInput {
  const base = attachEvents({ events });

  if (Option.isSome(handler)) {
    return { ...base, handler: handler.value };
  }

  return base;
}

function attachBudget({ base, budgetUsd }: AttachBudgetInput): OpenTestEngineInput {
  if (Option.isSome(budgetUsd)) {
    return { ...base, budgetUsd: budgetUsd.value };
  }

  return base;
}

function attachEnvironment({ base, environment }: AttachEnvironmentInput): OpenTestEngineInput {
  if (Option.isSome(environment)) {
    return { ...base, environment: environment.value };
  }

  return base;
}

function buildEngineOpenInput({ input, runner }: BuildEngineInput): OpenTestEngineInput {
  const base: OpenTestEngineInput = { runner, start: input.root };
  const budgetOption = Option.fromUndefinedOr(input.budgetUsd);
  const envOption = Option.fromUndefinedOr(input.environment);
  const withBudget = attachBudget({ base, budgetUsd: budgetOption });
  const withEnv = attachEnvironment({ base: withBudget, environment: envOption });

  if (input.isPrivate === undefined) {
    return withEnv;
  }

  return { ...withEnv, isPrivate: input.isPrivate };
}

async function executeMode({ engine, input }: ExecuteModeInput): Promise<Report> {
  const controller = new AbortController();
  const progress = createProgressRecorder();
  const mode = input.mode ?? 'check';
  const includeAll = input.includeAll ?? false;

  if (mode === 'scan') {
    return await engine.scan({ includeAll, paths: input.paths ?? [], signal: controller.signal, sink: progress.sink });
  }

  if (mode === 'improve') {
    return await engine.runImprove({ includeAll, paths: input.paths ?? [], signal: controller.signal, sink: progress.sink });
  }

  return await engine.check({ includeAll, signal: controller.signal, sink: progress.sink, targets: input.targets ?? [] });
}

/** Opens a test engine around `root`, runs `check` / `scan` / `improve`, and returns the report and calls. */
export async function runTestCheck(input: RunTestCheckInput): Promise<TestCheckResult> {
  const eventsOption = Option.fromUndefinedOr(input.events);
  const handlerOption = Option.fromUndefinedOr(input.handler);
  const fakeInput = buildFakeInput({ events: eventsOption, handler: handlerOption });
  const fake = createFakeRunner(fakeInput);
  const openInput = buildEngineOpenInput({ input, runner: fake.runner });
  const engine = await openTestEngine(openInput);
  const report = await executeMode({ engine, input });

  return { calls: fake.calls, engine, report };
}
