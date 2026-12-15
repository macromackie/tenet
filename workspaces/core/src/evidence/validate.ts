import { isDeepStrictEqual } from "node:util";
import { Effect } from "effect";
import { comparisonSide } from "../contracts/index.ts";
import { checkExclusion, completion, coverage, reconcile, validComparison } from "./coverage.ts";
import { decodeEvidence } from "./decode.ts";
import { EvidenceIntegrityError, integrity } from "./errors.ts";
import { Manifest } from "./manifest.ts";
import { matchesNative, type Native } from "./native.ts";
import { disjoint, summaries, expandedRows } from "./exclusions.ts";
import { Archived, type Finding, type Row } from "./report.ts";
import { comparisonIds } from "./transitions.ts";

function matches(item: Manifest["inventory"]["items"][number], row: Row) {
  return (
    row.clause === item.clause &&
    row.subject === item.subject &&
    row.scope === item.scope &&
    (!row.side || row.side === comparisonSide(item))
  );
}

const matchRows = Effect.fnUntraced(function* (
  { inventory: inv, comparisons, exclusions }: Manifest,
  rows: readonly Row[],
  native?: typeof Native.Type,
) {
  const byId = yield* reconcile(
    inv,
    comparisons ? [...rows, ...comparisons] : rows,
    Boolean(exclusions?.groups.length),
  );
  yield* integrity(byId.size === inv.items.length, "Missing obligation");
  if (native)
    yield* integrity(matchesNative(native, inv, byId), "Native targets do not match inventory");
  const reported = new Map(rows.map((r) => [r.id, r]));
  const historical = comparisons && (yield* comparisonIds(inv, byId));
  if (inv.mode === "reshape") {
    const expected = inv.items.filter((item) => !historical?.has(item.id));
    yield* integrity(
      expected.every((item, i) => rows[i]?.id === item.id),
      "Roadmap order mismatch",
    );
  }
  for (const item of inv.items) {
    if (historical)
      yield* integrity(
        reported.has(item.id) !== historical.has(item.id),
        "Assessment in wrong partition",
      );
    const row = byId.get(item.id);
    if (!row) return yield* new EvidenceIntegrityError({ message: "Missing obligation" });
    yield* integrity(matches(item, row), "Report does not match inventory");
    yield* checkExclusion(inv.mode, item, row.outcome);
  }
  return reported;
});

const matchLinks = Effect.fnUntraced(function* (
  run: string,
  findings: readonly Finding[],
  rows: ReadonlyMap<string, Row>,
  links: Manifest["links"],
) {
  const remaining = new Map(Object.entries(links));
  const violations = new Set<string>();
  for (const f of findings) {
    const id = remaining.get(f.id);
    if (!id)
      return yield* new EvidenceIntegrityError({ message: "Missing or duplicate finding link" });
    remaining.delete(f.id);
    const target = rows.get(id);
    yield* integrity(
      target?.outcome === "violated" && target.clause === f.clause,
      "Orphan finding",
    );
    yield* integrity(f.ask === `${run}/${f.id}`, "Invalid finding reference");
    yield* integrity(isDeepStrictEqual(target?.evidence, f.evidence), "Finding evidence mismatch");
    violations.add(id);
  }
  yield* integrity(remaining.size === 0, "Unused finding link");
  for (const r of rows.values()) {
    yield* integrity(r.outcome !== "violated" || violations.has(r.id), "Missing finding");
  }
});

export const checkReport = Effect.fnUntraced(function* (report: Archived, manifest: Manifest) {
  const { inventory, links, end } = manifest;
  const { run, mode, scope, snapshot, obligations, findings } = report;
  yield* integrity(mode === inventory.mode, "Mode mismatch");
  yield* integrity(isDeepStrictEqual(scope, inventory.scope), "Scope mismatch");
  yield* integrity(snapshot === inventory.snapshot, "Snapshot mismatch");
  const compact = manifest.exclusions;
  let requested = obligations;
  let excluded = 0;
  if (report.schema === "tenet.check/2") {
    if (!compact)
      return yield* new EvidenceIntegrityError({ message: "Missing exclusion inventory" });
    yield* integrity(disjoint(inventory, compact), "Overlapping exclusions");
    yield* integrity(
      isDeepStrictEqual(summaries(compact), report.exclusions),
      "Invalid exclusions",
    );
    yield* integrity(report.comparison === inventory.comparison, "Comparison mismatch");
    excluded = report.exclusions.reduce((n, g) => n + g.count, 0);
    const expanded = obligations.filter((o) => o.outcome === "excluded");
    if (expanded.length) {
      const expected = new Map(expandedRows(compact).map((row) => [row.id, row]));
      for (const row of expanded) {
        yield* integrity(
          isDeepStrictEqual(row, expected.get(row.id)),
          "Invalid expanded exclusion",
        );
        expected.delete(row.id);
      }
      yield* integrity(!expected.size, "Missing expanded exclusion");
      requested = obligations.filter((o) => o.outcome !== "excluded");
    }
  } else yield* integrity(!compact, "Unexpected exclusion inventory");
  yield* integrity(validComparison(inventory, requested), "Missing head-only comparison gap");
  const native = report.schema === "tenet.check/2" ? report.native : undefined;
  const rows = yield* matchRows(manifest, requested, native);
  yield* matchLinks(run, findings, rows, links);
  yield* integrity(
    isDeepStrictEqual(report.coverage, coverage(requested, excluded)),
    "Incorrect coverage",
  );
  const expected = completion(end, obligations);
  yield* integrity(report.complete === expected.complete, "Incorrect completion status");
  if (report.schema === "tenet.check/2" && report.completeness_reason)
    yield* integrity(
      report.completeness_reason === expected.completeness_reason,
      "Incorrect completion reason",
    );
  return report;
});

export const validateReport = Effect.fn("tenet.evidence.validateReport")(function* (
  raw: unknown,
  meta: unknown,
) {
  const manifest = yield* decodeEvidence(Manifest, meta);
  const report = yield* decodeEvidence(Archived, raw);
  return yield* checkReport(report, manifest);
});
