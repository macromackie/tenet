/** A fake case inspector for the examiner tests. */

import type { CaseStatus, InspectCase, InspectCaseInput } from '../../../examiner/index.mts';
import type { Case } from '../../../protocol/index.mts';

/** Input of `buildInspectCase`. A case left out of `statuses` applies, or is unchanged when it has no edit. */
export type BuildInspectCaseInput = { readonly statuses: Readonly<Record<string, CaseStatus>> };

/** The fake inspector and every case it was asked about. */
export type FakeInspect = { readonly cases: readonly Case[]; readonly inspectCase: InspectCase };

type ReadFallbackInput = { readonly case: Case };

/** The status of a case left out of the table: one with no edit changes nothing, and one with edits applies. */
function readFallback({ case: exam }: ReadFallbackInput): CaseStatus {
  const edits = exam.edits ?? [];

  if (edits.length === 0) {
    return 'unchanged';
  }

  return 'applies';
}

/** Builds an `InspectCase` that answers each case's status by its name, and records each case. */
export function buildInspectCase({ statuses }: BuildInspectCaseInput): FakeInspect {
  const entries = Object.entries(statuses);
  const caseStatuses = new Map(entries);
  const cases: Case[] = [];

  async function inspectCase({ case: exam }: InspectCaseInput): Promise<CaseStatus> {
    const fallback = readFallback({ case: exam });
    const status = caseStatuses.get(exam.name) ?? fallback;

    cases.push(exam);

    return await Promise.resolve(status);
  }

  return { cases, inspectCase };
}
