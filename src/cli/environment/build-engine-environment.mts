/** Converts CLI `Environment` and session metadata into `EngineEnvironment`. */
import { Option } from 'effect';
import type { EngineEnvironment } from '../operations.mts';
import type { Environment, ModelOverrides } from './types.mts';

/** Input of `buildEngineEnvironment`. */
type BuildEngineEnvironmentInput = Readonly<{
  environment: Environment;
  isAttended: boolean;
  person: Option.Option<string>;
  today: string;
}>;

type PickModelOverridesInput = Readonly<{ models: ModelOverrides }>;

type PickFieldInput<Shape extends object> = Readonly<{
  build: (value: string) => Shape;
  value: Option.Option<string>;
}>;

function pickField<Shape extends object>({ build, value }: PickFieldInput<Shape>): Partial<Shape> {
  if (Option.isSome(value)) {
    return build(value.value);
  }

  return {};
}

function makeExaminer(examiner: string): Readonly<{ examiner: string }> {
  return { examiner };
}

function makeKeeper(keeper: string): Readonly<{ keeper: string }> {
  return { keeper };
}

function makeLead(lead: string): Readonly<{ lead: string }> {
  return { lead };
}

function makePerson(person: string): Readonly<{ person: string }> {
  return { person };
}

function makeReplay(replay: string): Readonly<{ replay: string }> {
  return { replay };
}

function makeSandbox(sandbox: string): Readonly<{ sandbox: string }> {
  return { sandbox };
}

function makeSandboxImage(sandboxImage: string): Readonly<{ sandboxImage: string }> {
  return { sandboxImage };
}

function makeStateDirectory(stateDirectory: string): Readonly<{ stateDirectory: string }> {
  return { stateDirectory };
}

function buildEngineModels({ models }: PickModelOverridesInput): EngineEnvironment['models'] {
  return {
    ...pickField({ build: makeExaminer, value: models.examiner }),
    ...pickField({ build: makeKeeper, value: models.keeper }),
    ...pickField({ build: makeLead, value: models.lead }),
  };
}

/** Converts CLI `Environment` and session metadata into `EngineEnvironment` for the engine seam. */
export function buildEngineEnvironment({
  environment,
  isAttended,
  person,
  today,
}: BuildEngineEnvironmentInput): EngineEnvironment {
  return {
    hasModelKey: environment.hasModelKey,
    isAttended,
    models: buildEngineModels({ models: environment.models }),
    ...pickField({ build: makePerson, value: person }),
    ...pickField({ build: makeReplay, value: environment.replay }),
    ...pickField({ build: makeSandbox, value: environment.sandbox }),
    ...pickField({ build: makeSandboxImage, value: environment.sandboxImage }),
    ...pickField({ build: makeStateDirectory, value: environment.stateDirectory }),
    today,
  };
}
