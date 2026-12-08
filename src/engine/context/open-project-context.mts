/** Opening a project from disk into a `ProjectContext` or `BrokenContext` without throwing. */
import { resolve } from 'node:path';
import { Option, Result } from 'effect';
import {
  type CompiledExemptions,
  compileExemptions,
  type Config,
  CONFIG_FILE,
  type ContractProblem,
  createProblem,
  findProjectRoot,
  type Overrides,
  type Project,
  readConfig,
  readProjectContracts,
  resolveSettings,
  resolveStateDirectory,
  type Settings,
} from '../../contracts/index.mts';
import type { EngineEnvironment, JobRunner } from '../types.mts';
import type { BrokenContext, OpenedProject } from './types.mts';

/** Input of `openProjectContext`. */
type OpenProjectContextInput = Readonly<{
  budgetUsd?: number;
  environment: EngineEnvironment;
  isPrivate: boolean;
  runner: JobRunner;
  start: string;
}>;

type BuildBrokenInput = Readonly<{ problem: ContractProblem; root: string }>;

type BuildOverridesInput = Readonly<{
  budgetUsd?: number;
  environment: EngineEnvironment;
  isPrivate: boolean;
}>;

type ReadInventoryInput = Readonly<{
  config: Config;
  environment: EngineEnvironment;
  exempt: CompiledExemptions;
  project: Project;
  resolvedStart: string;
  runner: JobRunner;
  settings: Settings;
}>;

type ResolveConfigStepInput = Readonly<{
  budgetUsd?: number;
  config: Config;
  environment: EngineEnvironment;
  isPrivate: boolean;
  resolvedStart: string;
  root: string;
  runner: JobRunner;
}>;

type ResolveExemptionsInput = Readonly<{
  config: Config;
  environment: EngineEnvironment;
  isPrivate: boolean;
  resolvedStart: string;
  root: string;
  runner: JobRunner;
  settings: Settings;
}>;

function createBroken({ problem, root }: BuildBrokenInput): BrokenContext {
  return { kind: 'broken', problem, root };
}

function buildOverrides({ budgetUsd, environment, isPrivate }: BuildOverridesInput): Overrides {
  const budgetOption = Option.fromUndefinedOr(budgetUsd);
  const examiner = Option.fromUndefinedOr(environment.models.examiner);
  const keeper = Option.fromUndefinedOr(environment.models.keeper);
  const lead = Option.fromUndefinedOr(environment.models.lead);

  return { budgetUsd: budgetOption, examiner, isPrivate, keeper, lead };
}

async function readProjectInventory({
  config,
  environment,
  exempt,
  project,
  resolvedStart,
  runner,
  settings,
}: ReadInventoryInput): Promise<OpenedProject> {
  const loadedResult = await readProjectContracts({ exemptions: exempt, project });

  if (Result.isFailure(loadedResult)) {
    return createBroken({ problem: loadedResult.failure, root: project.root });
  }

  return {
    config,
    environment,
    exempt,
    kind: 'ready',
    loaded: loadedResult.success,
    project,
    runner,
    settings,
    start: resolvedStart,
  };
}

async function resolveExemptionsAndLoad({
  config,
  environment,
  isPrivate,
  resolvedStart,
  root,
  runner,
  settings,
}: ResolveExemptionsInput): Promise<OpenedProject> {
  const exemptResult = compileExemptions({ config });

  if (Result.isFailure(exemptResult)) {
    const problem = createProblem({ message: exemptResult.failure.message, path: CONFIG_FILE });

    return createBroken({ problem, root });
  }

  const configured = Option.fromUndefinedOr(environment.stateDirectory);
  const state = resolveStateDirectory({ configured, root });
  const project: Project = { isPrivate, root, state };

  return await readProjectInventory({
    config,
    environment,
    exempt: exemptResult.success,
    project,
    resolvedStart,
    runner,
    settings,
  });
}

type SelectOverridesInput = Readonly<{
  budgetUsd: Option.Option<number>;
  environment: EngineEnvironment;
  isPrivate: boolean;
}>;

function selectOverrides({
  budgetUsd,
  environment,
  isPrivate,
}: SelectOverridesInput): ReturnType<typeof buildOverrides> {
  if (Option.isNone(budgetUsd)) {
    return buildOverrides({ environment, isPrivate });
  }

  return buildOverrides({ budgetUsd: budgetUsd.value, environment, isPrivate });
}

async function resolveProjectFromConfig({
  budgetUsd,
  config,
  environment,
  isPrivate,
  resolvedStart,
  root,
  runner,
}: ResolveConfigStepInput): Promise<OpenedProject> {
  const budgetOption = Option.fromUndefinedOr(budgetUsd);
  const overrides = selectOverrides({ budgetUsd: budgetOption, environment, isPrivate });
  const settingsResult = resolveSettings({ config, overrides });

  if (Result.isFailure(settingsResult)) {
    return createBroken({ problem: settingsResult.failure, root });
  }

  return await resolveExemptionsAndLoad({
    config,
    environment,
    isPrivate,
    resolvedStart,
    root,
    runner,
    settings: settingsResult.success,
  });
}

/** Opens the project around `start`, never throwing on malformed `tenet.toml` or `CONTRACT.md`. */
export async function openProjectContext({
  budgetUsd,
  environment,
  isPrivate,
  runner,
  start,
}: OpenProjectContextInput): Promise<OpenedProject> {
  const resolvedStart = resolve(start);
  const root = await findProjectRoot({ start: resolvedStart });
  const configResult = await readConfig({ root });

  if (Result.isFailure(configResult)) {
    return createBroken({ problem: configResult.failure, root });
  }

  if (budgetUsd === undefined) {
    return await resolveProjectFromConfig({
      config: configResult.success,
      environment,
      isPrivate,
      resolvedStart,
      root,
      runner,
    });
  }

  return await resolveProjectFromConfig({
    budgetUsd,
    config: configResult.success,
    environment,
    isPrivate,
    resolvedStart,
    root,
    runner,
  });
}
