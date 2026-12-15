import { Effect } from "effect";
import type * as C from "../contracts/index.ts";
import type * as K from "../kernel/index.ts";
import { assess } from "./assessment.ts";
import { authorityResults } from "./authority.ts";
import { advisories, causes } from "./causes.ts";
import { nativeSummary } from "./native.ts";
import { completion, coverage, validComparison } from "./coverage.ts";
import { decodeEvidence, encode } from "./decode.ts";
import { invalid, type EvidenceError } from "./errors.ts";
import { partition, summaries, withPrior } from "./exclusions.ts";
import { findings, rowOrder } from "./findings.ts";
import { buildManifest, End, Inventory, type Manifest, type Policies } from "./manifest.ts";
import type { ObligationAssessment, StoredProof } from "./proof.ts";
import { CheckReport, type Archived, type Provenance, type Row, Timing } from "./report.ts";
import { comparisonIds, transitions } from "./transitions.ts";

export type Sealed = {
  report: Archived;
  bytes: string;
  manifest: Manifest;
  objects: ReadonlyMap<K.Digest, K.Json>;
};

type Prepared = Effect.Success<ReturnType<typeof partition>>;

const assessInventory = Effect.fnUntraced(function* (
  { inventory, exclusions }: Prepared,
  results: readonly ObligationAssessment[],
) {
  const selection = yield* decodeEvidence(Inventory, inventory);
  const plan = transitions(withPrior(selection, exclusions));
  const byId = yield* authorityResults(inventory, results, plan, exclusions.groups.length > 0);
  const historical = yield* comparisonIds(selection, byId, plan);
  const proofs = new Map<K.Digest, StoredProof>();
  const objects = new Map<K.Digest, K.Json>();
  const obligations: Row[] = [];
  const comparisons: Row[] = [];
  for (const item of selection.items) {
    const row = yield* assess(selection, item, byId.get(item.id), proofs, objects);
    if (historical.has(item.id)) comparisons.push(row);
    else obligations.push(row);
  }
  if (selection.mode !== "reshape") obligations.sort(rowOrder);
  return { selection, obligations, comparisons, proofs, objects, byId };
});

function phases(timing: Timing, start?: number) {
  const seal_ms = start === undefined ? (timing.seal_ms ?? 0) : performance.now() - start;
  const prepare_ms = timing.prepare_ms ?? 0;
  const verify_ms = timing.verify_ms ?? timing.total_ms - prepare_ms;
  return { ...timing, prepare_ms, verify_ms, seal_ms, total_ms: prepare_ms + verify_ms + seal_ms };
}

type Context = {
  health?: C.Health;
  inputs?: typeof Provenance.Type;
  native?: Parameters<typeof nativeSummary>[1];
};

const finish = Effect.fn("tenet.evidence.seal")(function* (
  prepared: Prepared,
  run: string,
  results: readonly ObligationAssessment[],
  timing: Timing,
  end: End,
  costUsd = 0,
  policy?: Policies,
  context: Context = {},
): Effect.fn.Return<Sealed, EvidenceError> {
  const start = timing.verify_ms === undefined ? undefined : performance.now();
  const data = yield* assessInventory(prepared, results);
  const { selection, obligations, comparisons, proofs, objects, byId } = data;
  if (!validComparison(selection, obligations))
    return yield* invalid("Missing head-only comparison gap");
  const diagnostics = yield* findings(run, obligations, proofs, selection.mode);
  const exclusions = summaries(prepared.exclusions);
  const count = exclusions.reduce((n, g) => n + g.count, 0);
  const dataReport: CheckReport = {
    schema: "tenet.check/2",
    run,
    snapshot: selection.snapshot,
    mode: selection.mode,
    scope: selection.scope,
    ...context.inputs,
    ...nativeSummary(selection, context.native),
    ...(selection.comparison ? { comparison: selection.comparison } : {}),
    coverage: coverage(obligations, count),
    findings: diagnostics.findings,
    obligations,
    exclusions,
    causes: causes(obligations, byId),
    advisories: advisories(selection, byId, context.health),
    ...completion(end, obligations),
    timing: phases(yield* decodeEvidence(Timing, timing), start),
    cost_usd: costUsd,
  };
  const report = yield* encode(CheckReport, dataReport);
  const bytes = JSON.stringify(report);
  const metadata = {
    inventory: selection,
    exclusions: prepared.exclusions,
    comparisons,
    links: diagnostics.links,
    end: yield* decodeEvidence(End, end),
  };
  const manifest = yield* buildManifest(bytes, metadata, proofs.keys(), objects, policy);
  return { report, bytes, manifest, objects };
});

export const prepareInventory = Effect.fnUntraced(function* (inv: C.Inventory) {
  const prepared = yield* partition(inv);
  return { inventory: prepared.inventory, seal: finish.bind(undefined, prepared) };
});

export const seal = Effect.fnUntraced(function* (
  run: string,
  inv: C.Inventory,
  results: readonly ObligationAssessment[],
  timing: Timing,
  end: End,
  costUsd = 0,
  policy?: Policies,
) {
  const prepared = yield* prepareInventory(inv);
  const excluded = results.filter((r) => r.outcome === "excluded");
  if (excluded.length) {
    const ids = new Set(inv.items.filter((o) => o.binding.kind === "semantic").map((o) => o.id));
    for (const row of excluded)
      if (
        inv.mode !== "mechanical" ||
        !ids.delete(row.id) ||
        !("reason" in row) ||
        !row.reason.trim()
      )
        return yield* invalid("Invalid exclusion");
    if (ids.size) return yield* invalid("Missing exclusion");
  }
  return yield* prepared.seal(
    run,
    results.filter((r) => r.outcome !== "excluded"),
    timing,
    end,
    costUsd,
    policy,
  );
});
