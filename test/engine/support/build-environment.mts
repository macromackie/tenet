/** Constructing deterministic offline `EngineEnvironment` fixtures for engine tests. */
import { Option } from 'effect';
import type { EngineEnvironment } from 'tenet/engine';

/** Input of `buildTestEnvironment`. */
type BuildTestEnvironmentInput = Readonly<{
  baseRef?: string;
  hasModelKey?: boolean;
  isAttended?: boolean;
  models?: EngineEnvironment['models'];
  person?: string;
  replay?: string;
  sandbox?: string;
  sandboxImage?: string;
  stateDirectory?: string;
  today?: string;
  withoutPerson?: boolean;
}>;

type AttachFieldInput = Readonly<{
  base: EngineEnvironment;
  key: 'baseRef' | 'replay' | 'sandbox' | 'sandboxImage' | 'stateDirectory';
  value: Option.Option<string>;
}>;

function attachOptionalField({ base, key, value }: AttachFieldInput): EngineEnvironment {
  if (Option.isNone(value)) {
    return base;
  }

  return { ...base, [key]: value.value };
}

type AttachAllInput = Readonly<{ base: EngineEnvironment; input: BuildTestEnvironmentInput }>;

function attachAllOptionalFields({ base, input }: AttachAllInput): EngineEnvironment {
  const baseRef = Option.fromUndefinedOr(input.baseRef);
  const replay = Option.fromUndefinedOr(input.replay);
  const sandbox = Option.fromUndefinedOr(input.sandbox);
  const sandboxImage = Option.fromUndefinedOr(input.sandboxImage);
  const stateDirectory = Option.fromUndefinedOr(input.stateDirectory);
  const withBase = attachOptionalField({ base, key: 'baseRef', value: baseRef });
  const withReplay = attachOptionalField({ base: withBase, key: 'replay', value: replay });
  const withSandbox = attachOptionalField({ base: withReplay, key: 'sandbox', value: sandbox });
  const withImage = attachOptionalField({ base: withSandbox, key: 'sandboxImage', value: sandboxImage });

  return attachOptionalField({ base: withImage, key: 'stateDirectory', value: stateDirectory });
}

/** Builds a default offline `EngineEnvironment` (`hasModelKey: true`, `person: 'Alex'`, `today: '2026-04-17'`). */
export function buildTestEnvironment(input: BuildTestEnvironmentInput = {}): EngineEnvironment {
  const { hasModelKey = true, isAttended = true, models = {}, person = 'Alex', today = '2026-04-17', withoutPerson = false } = input;
  const base: EngineEnvironment = { hasModelKey, isAttended, models, today };
  const withLocations = attachAllOptionalFields({ base, input });

  if (withoutPerson) {
    return withLocations;
  }

  return { ...withLocations, person };
}
