/** What every job of a pack exam shares: the keeper model and reading-key check. */
import { Option } from 'effect';
import { DEFAULT_KEEPER_MODEL } from '../contracts/index.mts';
import { type Mode, PackExamError, type ToolEnv } from './types.mts';

/** Input of `readSettings`. */
type ReadSettingsInput = { readonly env: ToolEnv; readonly includeReading: boolean; readonly mode: Mode };

/** The default keeper model. */
type Settings = { readonly keeper: string };

/** Validates that a live reading exam has an API key and returns the default keeper model. */
export function readSettings({ env, includeReading, mode }: ReadSettingsInput): Settings {
  if (mode === 'bless' && includeReading && Option.isNone(env.key)) {
    throw new PackExamError({ message: 'a reading exam needs OPENROUTER_API_KEY; pass --no-reading to run the script exams only' });
  }

  return { keeper: DEFAULT_KEEPER_MODEL };
}
