import { isDeepStrictEqual } from "node:util";
import { Effect } from "effect";
import { checkExclusion, isComplete, coverage, reconcile } from "./coverage.ts";
import { decodeEvidence } from "./decode.ts";
import { EvidenceIntegrityError, integrity } from "./errors.ts";
import { Manifest } from "./manifest.ts";
import { CheckReport, type Finding, type Row } from "./report.ts";
import { comparisonIds } from "./transitions.ts";

const matchRows = Effect.fnUntraced(function* (
  { inventory: inv, comparisons }: Manifest,
  rows: readonly Row[],
) {
  const byId = yield* reconcile(inv, comparisons ? [...rows, ...comparisons] : rows);
  yield* integrity(byId.size === inv.items.length, "Missing obligation");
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
    yield* integrity(
      row.clause === item.clause && row.subject === item.subject && row.scope === item.scope,
      "Report does not match inventory",
    );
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

export const checkReport = Effect.fnUntraced(function* (report: CheckReport, manifest: Manifest) {
  const { inventory, links, end } = manifest;
  const { run, mode, scope, snapshot, obligations, findings } = report;
  yield* integrity(mode === inventory.mode, "Mode mismatch");
  yield* integrity(isDeepStrictEqual(scope, inventory.scope), "Scope mismatch");
  yield* integrity(snapshot === inventory.snapshot, "Snapshot mismatch");
  const rows = yield* matchRows(manifest, obligations);
  yield* matchLinks(run, findings, rows, links);
  yield* integrity(isDeepStrictEqual(report.coverage, coverage(obligations)), "Incorrect coverage");
  yield* integrity(report.complete === isComplete(end, obligations), "Incorrect completion status");
  return report;
});

export const validateReport = Effect.fn("tenet.evidence.validateReport")(function* (
  raw: unknown,
  meta: unknown,
) {
  const manifest = yield* decodeEvidence(Manifest, meta);
  const report = yield* decodeEvidence(CheckReport, raw);
  return yield* checkReport(report, manifest);
});
