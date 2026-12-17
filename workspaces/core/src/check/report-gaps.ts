import { groupSites } from "./macro-gap-sites.ts";
import type { ChecklistDoc } from "./types.ts";

export function aggregateReportGaps(doc: ChecklistDoc) {
  return groupSites([
    ...new Map(
      [...doc.gaps, ...doc.claims.flatMap((c) => c.gaps)].map((g) => [JSON.stringify(g), g]),
    ).values(),
  ]);
}
