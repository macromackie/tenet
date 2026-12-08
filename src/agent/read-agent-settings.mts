/** Reads the agent runtime's settings from an environment record that the caller passes in. */
import { Option } from 'effect';

/** The default endpoint when `OPENROUTER_BASE_URL` is not set. */
const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';

/** The environment variables the runtime reads, as plain strings. */
type AgentEnvironment = Readonly<Partial<Record<string, string>>>;

/** The runtime settings found in an environment. */
export type AgentSettings = {
  readonly baseUrl: string;
  readonly key: Option.Option<string>;
  readonly record: Option.Option<string>;
  readonly replay: Option.Option<string>;
};

/** Input of `readAgentSettings`. */
type ReadAgentSettingsInput = { readonly env: AgentEnvironment };

type ReadValueInput = { readonly env: AgentEnvironment; readonly name: string };

function readValue({ env, name }: ReadValueInput): Option.Option<string> {
  const value = Option.fromNullishOr(env[name]);

  return Option.filter(value, (text) => text.length > 0);
}

/** Reads the base URL, the key, the replay folder and the record folder. Empty values count as unset. */
export function readAgentSettings({ env }: ReadAgentSettingsInput): AgentSettings {
  const base = readValue({ env, name: 'OPENROUTER_BASE_URL' });

  return {
    baseUrl: Option.getOrElse(base, () => DEFAULT_BASE_URL),
    key: readValue({ env, name: 'OPENROUTER_API_KEY' }),
    record: readValue({ env, name: 'TENET_RECORD' }),
    replay: readValue({ env, name: 'TENET_REPLAY' }),
  };
}
