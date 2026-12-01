/** A fake case inspector for gate tests. */

import type { CaseStatus, InspectCase, InspectCaseInput } from '../../../gate/index.mts';

/** Input of `buildInspectCase`. A case left out of `statuses` applies. */
export type BuildInspectCaseInput = { readonly statuses: Readonly<Record<string, CaseStatus>> };

/** Builds an `InspectCase` that answers each case's status by its name. */
export function buildInspectCase({ statuses }: BuildInspectCaseInput): InspectCase {
  const entries = Object.entries(statuses);
  const caseStatuses = new Map(entries);

  async function inspectCase({ case: exam }: InspectCaseInput): Promise<CaseStatus> {
    const status = caseStatuses.get(exam.name) ?? 'applies';

    return await Promise.resolve(status);
  }

  return inspectCase;
}
