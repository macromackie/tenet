import type { Diagnostic, Evidence } from "./receipt.ts";
type Observation = {
  id: string;
  diagnostics: readonly Diagnostic[];
  gaps: readonly string[];
};
export function coverage(
  expected: readonly string[],
  observations: readonly Observation[],
): Evidence {
  const wanted = new Set(expected);
  const seen = new Map<string, Observation>();
  const duplicate = new Set<string>();
  const gaps = new Set<string>();
  const diagnostics: Diagnostic[] = [],
    covered: string[] = [];
  if (wanted.size !== expected.length) gaps.add("Duplicate expected subjects");
  for (const row of observations) {
    if (!wanted.has(row.id)) {
      gaps.add("Unknown subject " + row.id);
      continue;
    }
    if (seen.has(row.id)) duplicate.add(row.id);
    seen.set(row.id, row);
  }
  for (const id of [...wanted].sort()) {
    const row = seen.get(id);
    if (!row) {
      gaps.add("Missing subject " + id);
      continue;
    }
    if (duplicate.has(id)) {
      gaps.add("Duplicate subject " + id);
      continue;
    }
    if (mismatch(row)) {
      gaps.add("Mismatched subject " + id);
      continue;
    }
    diagnostics.push(...row.diagnostics);
    row.gaps.forEach((g) => gaps.add(g));
    if (!row.gaps.length) covered.push(id);
  }
  return { covered, diagnostics, gaps: [...gaps] };
}

function mismatch(row: Observation) {
  return row.diagnostics.some((d) => d.subject !== row.id);
}
