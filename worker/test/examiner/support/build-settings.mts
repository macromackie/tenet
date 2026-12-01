/** Builds the settings of a job for the examiner tests. */

import type { Settings } from '../../../protocol/index.mts';
import { KEEPER_MODEL } from './constants.mts';

/** Input of `buildSettings`. */
export type BuildSettingsInput = { readonly examiner: string };

/** Settings with the given examiner model and the keeper model `KEEPER_MODEL`. */
export function buildSettings({ examiner }: BuildSettingsInput): Settings {
  return { budget_usd: 1, models: { examiner, keeper: KEEPER_MODEL, lead: 'lead/large' }, private: false };
}
