import { Effect } from "effect";
import type * as C from "../contracts/index.ts";
import type * as K from "../kernel/index.ts";
import { assess } from "./assessment.ts";
import { authorityResults } from "./authority.ts";
import { isComplete, coverage } from "./coverage.ts";
import { decodeEvidence, encode } from "./decode.ts";
import type { EvidenceError } from "./errors.ts";
import { findings, rowOrder } from "./findings.ts";
import { buildManifest, End, Inventory, type Manifest, type Policies } from "./manifest.ts";
import type { ObligationAssessment, StoredProof } from "./proof.ts";
import { ReportBytes, type CheckReport, type Row, Timing } from "./report.ts";
import { comparisonIds, transitions } from "./transitions.ts";

export type Sealed = {
  report: CheckReport;
  bytes: string;
  manifest: Manifest;
  objects: ReadonlyMap<K.Digest, K.Json>;
};

const assessInventory = Effect.fnUntraced(function* (
  inv: C.Inventory,
  results: readonly ObligationAssessment[],
) {
  const selection = yield* decodeEvidence(Inventory, inv);
  const plan = transitions(selection);
  const byId = yield* authorityResults(inv, results, plan);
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
  return { selection, obligations, comparisons, proofs, objects };
});

export const seal = Effect.fn("tenet.evidence.seal")(function* (
  run: string,
  inv: C.Inventory,
  results: readonly ObligationAssessment[],
  timing: Timing,
  end: End,
  costUsd = 0,
  policy?: Policies,
): Effect.fn.Return<Sealed, EvidenceError> {
  const { selection, obligations, comparisons, proofs, objects } = yield* assessInventory(
    inv,
    results,
  );
  const diagnostics = yield* findings(run, obligations, proofs, selection.mode);
  const report: CheckReport = {
    schema: "tenet.check/1",
    run,
    snapshot: selection.snapshot,
    mode: selection.mode,
    scope: selection.scope,
    coverage: coverage(obligations),
    findings: diagnostics.findings,
    obligations,
    complete: isComplete(end, obligations),
    timing: yield* decodeEvidence(Timing, timing),
    cost_usd: costUsd,
  };
  const bytes = yield* encode(ReportBytes, report);
  const metadata = {
    inventory: selection,
    comparisons,
    links: diagnostics.links,
    end: yield* decodeEvidence(End, end),
  };
  const manifest = yield* buildManifest(bytes, metadata, proofs.keys(), objects, policy);
  return { report, bytes, manifest, objects };
});
