/** Reads CLI environment variables once into a typed `Environment` record. */
import { Option } from 'effect';
import type { Environment, GitHubEnvironment, ModelOverrides, ScreenEnvironment } from './types.mts';

const CONTAINER_SANDBOX = 'container';
const UTF8_LOCALE_PATTERN = /utf-?8/v;

/** Input of `readEnvironment`. */
type ReadEnvironmentInput = Readonly<{ env: NodeJS.ProcessEnv }>;

type ReadTextInput = Readonly<{ env: NodeJS.ProcessEnv; name: string }>;
type ReadEnvInput = Readonly<{ env: NodeJS.ProcessEnv }>;

function readText({ env, name }: ReadTextInput): Option.Option<string> {
  const value = env[name];

  if (value === undefined || value.length === 0) {
    return Option.none();
  }

  return Option.some(value);
}

function isSet({ env, name }: ReadTextInput): boolean {
  const value = readText({ env, name });

  return Option.isSome(value);
}

function readGitHub({ env }: ReadEnvInput): GitHubEnvironment {
  return {
    baseRef: readText({ env, name: 'GITHUB_BASE_REF' }),
    commentFile: readText({ env, name: 'TENET_COMMENT_FILE' }),
    eventName: readText({ env, name: 'GITHUB_EVENT_NAME' }),
    eventPath: readText({ env, name: 'GITHUB_EVENT_PATH' }),
    isActionsRun: isSet({ env, name: 'GITHUB_ACTIONS' }),
    stepSummary: readText({ env, name: 'GITHUB_STEP_SUMMARY' }),
  };
}

function readModels({ env }: ReadEnvInput): ModelOverrides {
  return {
    examiner: readText({ env, name: 'TENET_EXAMINER_MODEL' }),
    keeper: readText({ env, name: 'TENET_KEEPER_MODEL' }),
    lead: readText({ env, name: 'TENET_LEAD_MODEL' }),
  };
}

function readScreen({ env }: ReadEnvInput): ScreenEnvironment {
  const lcAll = readText({ env, name: 'LC_ALL' });
  const lcCtype = Option.orElse(lcAll, () => readText({ env, name: 'LC_CTYPE' }));
  const langOrEarlier = Option.orElse(lcCtype, () => readText({ env, name: 'LANG' }));
  const locale = Option.getOrElse(langOrEarlier, () => '').toLowerCase();
  const rawTerm = readText({ env, name: 'TERM' });
  const term = Option.getOrElse(rawTerm, () => '');

  return {
    hasNoColor: isSet({ env, name: 'NO_COLOR' }),
    isDumbTerminal: term === 'dumb',
    isUtf8: UTF8_LOCALE_PATTERN.test(locale),
  };
}

/** Reads CLI environment settings from `env`, treating empty strings as unset. */
export function readEnvironment({ env }: ReadEnvironmentInput): Environment {
  const sandboxImage = readText({ env, name: 'TENET_SANDBOX_IMAGE' });
  const explicitSandbox = readText({ env, name: 'TENET_SANDBOX' });
  const sandbox = Option.orElse(explicitSandbox, () => Option.map(sandboxImage, () => CONTAINER_SANDBOX));

  return {
    github: readGitHub({ env }),
    hasModelKey: isSet({ env, name: 'OPENROUTER_API_KEY' }),
    isCi: isSet({ env, name: 'CI' }),
    models: readModels({ env }),
    replay: readText({ env, name: 'TENET_REPLAY' }),
    sandbox,
    sandboxImage,
    screen: readScreen({ env }),
    stateDirectory: readText({ env, name: 'TENET_STATE_DIR' }),
  };
}
