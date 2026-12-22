import type { ChecklistDoc } from "./checklist-document.ts";
import type { Gap } from "../evidence/evidence-records.ts";
import type { Digest } from "../../snapshot/index.ts";

// The public report uses one code to join a site to its row and claim gaps.
// Each claim keeps its original adapter, receipt and retry instructions.
export function siteCode(site: Digest) {
  return `macro_expansion/${site}` as const;
}

function unique(known: Set<string> | undefined) {
  if (known?.size === 1) return [...known][0];
  return;
}

function groupSites(gaps: Gap[]) {
  const groups = new Map<string, Gap[]>();
  const result: Gap[] = [];
  const byReason = new Map<string, Set<string>>();
  for (const gap of gaps)
    if (gap.code.startsWith("macro_expansion/"))
      byReason.getOrInsertComputed(gap.reason, () => new Set()).add(gap.code);
  for (const gap of gaps) {
    const code = gap.code.startsWith("macro_expansion/")
      ? gap.code
      : unique(byReason.get(gap.reason));
    if (!code) result.push(gap);
    else groups.getOrInsertComputed(code, () => []).push(gap);
  }
  for (const [code, group] of groups) {
    const first = group[0];
    if (!first) continue;
    const retry = [...new Set(group.map((g) => g.retry))].join(" ");
    result.push({ code, claim: null, reason: first.reason, retry });
  }
  return result;
}

export function aggregateReportGaps(doc: ChecklistDoc) {
  return groupSites([
    ...new Map(
      [...doc.gaps, ...doc.claims.flatMap((c) => c.gaps)].map((g) => [JSON.stringify(g), g]),
    ).values(),
  ]);
}
