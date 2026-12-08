/** Resolving job settings from CLI/environment overrides, `tenet.toml`, and built-in defaults. */
import { Option, Result } from 'effect';
import {
  attachHelp,
  type ContractProblem,
  createProblem,
  type Reshape,
  type Settings,
} from '../vocabulary/index.mts';
import {
  CONFIG_FILE,
  DEFAULT_BUDGET_USD,
  DEFAULT_EXAMINER_MODEL,
  DEFAULT_KEEPER_MODEL,
  DEFAULT_LEAD_MODEL,
} from './constants.mts';
import type { Config, Fixed, Models, ModelsConfig, Overrides } from './types.mts';

/** Input of `resolveSettings`. */
type ResolveSettingsInput = Readonly<{ config: Config; overrides: Overrides }>;

type PickModelInput = Readonly<{ fallback: string; override: Option.Option<string>; written: Option.Option<string> }>;
type ResolveModelsInput = Readonly<{ config: Config; overrides: Overrides }>;
type ConfigOnlyInput = Readonly<{ config: Config }>;
type ResolveBudgetInput = Readonly<{ config: Config; overrides: Overrides }>;
type WireFixed = NonNullable<Settings['fixed']>;

function pickModel({ fallback, override, written }: PickModelInput): string {
  if (Option.isSome(override)) {
    return override.value;
  }

  if (Option.isSome(written)) {
    return written.value;
  }

  return fallback;
}

function readWrittenModels({ config }: ConfigOnlyInput): ModelsConfig {
  if (Option.isSome(config.models)) {
    return config.models.value;
  }

  const none = Option.none<string>();

  return { examiner: none, keeper: none, lead: none };
}

function resolveModels({ config, overrides }: ResolveModelsInput): Models {
  const written = readWrittenModels({ config });
  const examiner = pickModel({ fallback: DEFAULT_EXAMINER_MODEL, override: overrides.examiner, written: written.examiner });
  const keeper = pickModel({ fallback: DEFAULT_KEEPER_MODEL, override: overrides.keeper, written: written.keeper });
  const lead = pickModel({ fallback: DEFAULT_LEAD_MODEL, override: overrides.lead, written: written.lead });

  return { examiner, keeper, lead };
}

function resolveBudget({ config, overrides }: ResolveBudgetInput): number {
  if (Option.isSome(overrides.budgetUsd)) {
    return overrides.budgetUsd.value;
  }

  if (Option.isSome(config.budget)) {
    return config.budget.value.usd;
  }

  return DEFAULT_BUDGET_USD;
}

function readFixedOption({ config }: ConfigOnlyInput): Fixed {
  if (Option.isSome(config.fixed)) {
    return config.fixed.value;
  }

  return { reshape: Option.none(), suite: Option.none(), surface: Option.none() };
}

type ResolveReshapeInput = Readonly<{ reshape: Option.Option<Reshape> }>;

function resolveReshape({ reshape }: ResolveReshapeInput): Reshape {
  if (Option.isSome(reshape)) {
    return reshape.value;
  }

  return 'off';
}

function buildWireFixed({ config }: ConfigOnlyInput): WireFixed {
  const fixed = readFixedOption({ config });
  const reshape = resolveReshape({ reshape: fixed.reshape });

  if (Option.isSome(fixed.suite) && Option.isSome(fixed.surface)) {
    return { reshape, suite: fixed.suite.value, surface: fixed.surface.value };
  }

  if (Option.isSome(fixed.suite)) {
    return { reshape, suite: fixed.suite.value };
  }

  if (Option.isSome(fixed.surface)) {
    return { reshape, surface: fixed.surface.value };
  }

  return { reshape };
}

type SameModelInput = Readonly<{ keeper: string }>;

function buildSameModelProblem({ keeper }: SameModelInput): ContractProblem {
  const quoted = JSON.stringify(keeper);
  const base = createProblem({ message: `the examiner model ${quoted} is also the keeper model`, path: CONFIG_FILE });

  return attachHelp({ help: "Choose an examiner model that differs from the keeper's.", problem: base });
}

/**
 * Resolves settings for one job: each value comes from `overrides`, else `config`, else built-in defaults. Refuses a
 * configuration where examiner and keeper resolve to the same model.
 */
export function resolveSettings({ config, overrides }: ResolveSettingsInput): Result.Result<Settings, ContractProblem> {
  const models = resolveModels({ config, overrides });

  if (models.examiner === models.keeper) {
    const problem = buildSameModelProblem({ keeper: models.keeper });

    return Result.fail(problem);
  }

  const budgetUsd = resolveBudget({ config, overrides });
  const fixed = buildWireFixed({ config });
  const timeLimit = Option.fromUndefinedOr(overrides.timeLimitSeconds);

  const base: Settings = {
    budget_usd: budgetUsd,
    fixed,
    models,
    private: overrides.isPrivate,
    ...(config.exempt.length > 0 && { exempt: config.exempt }),
    ...(Option.isSome(timeLimit) && { time_limit_seconds: timeLimit.value }),
  };

  return Result.succeed(base);
}
