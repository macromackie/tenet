/** Builds job settings with a given `[fixed]` table, for fixed contract tests. */

import type { Settings } from '../../../protocol/index.mts';

/** Input of `buildSettings`. */
export type BuildSettingsInput = { readonly fixed?: Settings['fixed'] };

/** Settings with a small budget, three model names, and the given `[fixed]` table. */
export function buildSettings({ fixed }: BuildSettingsInput): Settings {
  const models = { examiner: 'examiner-model', keeper: 'keeper-model', lead: 'lead-model' };

  if (fixed === undefined) {
    return { budget_usd: 1, models, private: false };
  }

  return { budget_usd: 1, fixed, models, private: false };
}
