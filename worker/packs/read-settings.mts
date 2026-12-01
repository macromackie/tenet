/** What every job of a pack exam shares: the keeper model and the worker environments. */
import { readFile } from 'node:fs/promises';
import { Option } from 'effect';
import { type Envs, type Mode, PackExamError, type ToolEnv } from './types.mts';

/** Input of `readSettings`. */
type ReadSettingsInput = { readonly env: ToolEnv; readonly includeReading: boolean; readonly mode: Mode };

/** The default keeper model and the two worker environments. */
type Settings = { readonly envs: Envs; readonly keeper: string };

const SETTINGS = new URL('../../crates/tenet-contracts/src/settings/config.rs', import.meta.url);
const KEEPER_CONSTANT = /DEFAULT_KEEPER_MODEL: &str = "(?<model>[^"]+)";/v;

/** The default keeper model, read from the one place the CLI defines it, so receipts name the keeper projects get. */
async function readKeeperModel(): Promise<string> {
  const text = await readFile(SETTINGS, 'utf-8');
  const model = KEEPER_CONSTANT.exec(text)?.groups?.['model'];

  if (model === undefined) {
    throw new PackExamError({ message: 'cannot find DEFAULT_KEEPER_MODEL in tenet-contracts' });
  }

  return model;
}

type ReadEnvsInput = ReadSettingsInput;

/**
 * Only `PATH` and `HOME` for script jobs, so a script exam can never reach a model. Reading jobs also get the model
 * key and base URL. A live reading exam without a key ends the tool. No value is ever printed.
 */
function readEnvs({ env, mode, includeReading }: ReadEnvsInput): Envs {
  const script = { HOME: env.home, PATH: env.path };

  if (mode === 'bless' && includeReading && Option.isNone(env.key)) {
    throw new PackExamError({ message: 'a reading exam needs OPENROUTER_API_KEY; pass --no-reading to run the script exams only' });
  }

  const keys = Option.map(env.key, (key) => ({ OPENROUTER_API_KEY: key }));
  const urls = Option.map(env.baseUrl, (url) => ({ OPENROUTER_BASE_URL: url }));
  const withKey = { ...script, ...Option.getOrElse(keys, () => ({})) };

  return { reading: { ...withKey, ...Option.getOrElse(urls, () => ({})) }, script };
}

/** Reads the keeper model and builds the worker environments. */
export async function readSettings(input: ReadSettingsInput): Promise<Settings> {
  const keeper = await readKeeperModel();
  const envs = readEnvs(input);

  return { envs, keeper };
}
