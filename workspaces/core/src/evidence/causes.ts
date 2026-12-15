import { Schema } from "effect";
import {
  GraphIssue,
  GraphWarning,
  diagnostic,
  CeilingEvidence,
  type Health,
  type Inventory,
} from "../contracts/index.ts";
import { Digest, fingerprint } from "../kernel/index.ts";
import { Text } from "./decode.ts";
import type { ObligationAssessment } from "./proof.ts";
import type { Row } from "./report.ts";

const Tool = Schema.Struct({
  kind: Schema.Literals([
    "missing_tool",
    "missing_runtime",
    "ambiguous_tool",
    "launch_failed",
    "isolation_unavailable",
    "input_unavailable",
  ]),
  tool: Text,
  target: Text,
  exit_code: Schema.NullOr(Schema.Int),
  stderr_head: Schema.String.check(Schema.makeFilter((s) => Buffer.byteLength(s) <= 2048)),
});
export const CauseGroup = Schema.Struct({
  id: Digest,
  kind: Text,
  message: Text,
  targets: Schema.Array(Text),
  count: Schema.Natural,
  tool: Schema.optionalKey(Text),
  exit_code: Schema.optionalKey(Schema.NullOr(Schema.Int)),
  stderr_head: Schema.optionalKey(Schema.String),
});
export const Advisory = Schema.Struct({
  kind: Schema.Literals([
    "ratchet_debt",
    "empty_scope",
    "empty_workspace_glob",
    "unmatched_include",
    "ineffective_exclusion",
    "unsupported",
    "standalone",
  ]),
  subject: Text,
  message: Text,
  clause: Schema.optionalKey(Text),
  ceiling: Schema.optionalKey(CeilingEvidence),
});
type Advisory = typeof Advisory.Type;

const GraphSupport = Schema.Struct({ issues: Schema.Array(GraphIssue) });
type Cause = {
  target: string;
  detail: Omit<typeof CauseGroup.Type, "id" | "targets" | "count">;
  id?: Digest;
};

function issues(row: Row, result?: ObligationAssessment): Cause[] {
  if (!row.reason) return [];
  const support: unknown =
    result && ("proof" in result ? result.proof.trace.value.support : result.support);
  if (Schema.is(Tool)(support)) {
    const { target, ...issue } = support;
    return [{ target, detail: { ...issue, message: row.reason } }];
  }
  const remaining = new Set(row.reason.split("\n").filter((s) => s.trim()));
  const found: Cause[] = [];
  if (Schema.is(GraphSupport)(support)) {
    for (const issue of support.issues) {
      const message = diagnostic(issue);
      if (remaining.delete(message))
        found.push({ id: issue.id, target: row.subject, detail: { kind: issue.kind, message } });
    }
  }
  for (const message of remaining)
    found.push({ target: row.subject, detail: { kind: "gap", message } });
  return found;
}

export function causes(rows: readonly Row[], results: ReadonlyMap<string, ObligationAssessment>) {
  const groups = new Map<Digest, typeof CauseGroup.Type & { count: number }>();
  const targets = new Map<Digest, Set<string>>();
  for (const row of rows) {
    for (const { target, detail, id: root } of issues(row, results.get(row.id))) {
      const id = root ?? fingerprint(detail);
      const group = groups.getOrInsertComputed(id, () => ({
        id,
        ...detail,
        targets: [],
        count: 0,
      }));
      group.count++;
      targets.getOrInsertComputed(id, () => new Set<string>()).add(target);
    }
  }
  return [...groups.values()].map((group) => ({
    ...group,
    targets: [...(targets.get(group.id) ?? [])].sort(),
  }));
}

function languageIssues(health: Health, result: Advisory[]) {
  for (const { status, language, standalone, roots } of health.languages) {
    if (status === "unsupported")
      result.push({
        kind: status,
        subject: language,
        message: "Unsupported language at " + (roots.join(", ") || "."),
      });
    for (const subject of standalone)
      result.push({ kind: "standalone", subject, message: "Standalone " + language + " file" });
  }
}

const hasWarnings = Schema.is(Schema.Struct({ warnings: Schema.Array(GraphWarning) }));

function workspaceWarnings(
  inv: Inventory,
  results: ReadonlyMap<string, ObligationAssessment>,
): Advisory[] {
  const dag = inv.items.find(
    (item) => item.cell === "head/head" && item.clause === "universal@1#module-dag",
  );
  const result = dag && results.get(dag.id);
  if (!result) return [];
  const support: unknown = "proof" in result ? result.proof.trace.value.support : result.support;
  if (!hasWarnings(support)) return [];
  return support.warnings.map(({ kind, path, pattern }) => ({
    kind,
    subject: path,
    message: "No package manifests match " + JSON.stringify(pattern) + ".",
  }));
}

export function advisories(
  inv: Inventory,
  results: ReadonlyMap<string, ObligationAssessment>,
  health?: Health,
) {
  const result = workspaceWarnings(inv, results);
  for (const { ratchet, subject, clause, cell } of inv.items) {
    if (cell !== "head/head" || ratchet?.outcome !== "debt") continue;
    const ceiling = ratchet.evidence;
    result.push({
      kind: "ratchet_debt",
      clause,
      subject,
      ceiling,
      message: ceiling.actual - ceiling.nominal + " lines of existing size debt",
    });
  }
  if (!health) return result;
  for (const subject of health.empty_scopes)
    result.push({ kind: "empty_scope", subject, message: "No files match the governing scope." });
  for (const { contract, glob } of health.unmatched_includes)
    result.push({ kind: "unmatched_include", subject: contract, message: glob });
  for (const { contract, glob } of health.ineffective_exclusions)
    result.push({ kind: "ineffective_exclusion", subject: contract, message: glob });
  languageIssues(health, result);
  return result;
}
