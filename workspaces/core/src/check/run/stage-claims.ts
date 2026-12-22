import { Effect } from "effect";
import { type Digest, jsonBytes } from "../../snapshot/index.ts";
import type { PlanClaim } from "../../contracts/index.ts";
import { claimRoot, dependencies, rowRoots } from "../history/dependencies.ts";
import { Roots } from "../history/sealed-run.ts";
import type { Inputs } from "../history/invalidation.ts";
import type { Run } from "./dispatch.ts";
import { problem, parse } from "../evidence/check-errors.ts";
import type { RunStoreShape } from "../history/run-store.ts";
import type { Claim, ChecklistDoc } from "../checklist/checklist-document.ts";
import { observationIndex } from "../history/observation-index.ts";

function reusable(claim: Claim) {
  return (
    claim.complete &&
    claim.settled &&
    ["pass", "unchanged"].includes(claim.state) &&
    !claim.gaps.length &&
    (!claim.origin || !!claim.dependencies)
  );
}
type ClaimEntry = Roots["claims"][number];
function originReader(run: Pick<Run, "previous" | "store">) {
  const originals = new Map<string, Map<Digest, ClaimEntry>>();
  return Effect.fnUntraced(function* (originRun: string) {
    const cached = originals.get(originRun);
    if (cached) return cached;
    const archive =
      run.previous?.report.run === originRun ? run.previous : yield* run.store.read(originRun);
    const roots =
      run.store.verifiedProof?.(archive)?.roots ??
      (yield* parse(Roots, yield* archive.get(archive.seal.dependencyRoots)));
    const index = new Map(roots.claims.map((entry) => [entry.id, entry]));
    if (index.size !== roots.claims.length) return yield* problem("Duplicate origin proof");
    originals.set(originRun, index);
    return index;
  });
}
const stageClaim = Effect.fnUntraced(function* (
  ctx: Inputs,
  select: ReturnType<typeof observationIndex>,
  claim: Claim,
  rule: PlanClaim,
) {
  let refs: ReturnType<typeof select> | undefined;
  const observations = () => (refs ??= select(claim));
  const manifest = yield* dependencies(ctx, rule, { stage: observations });
  if (!manifest.closed) return;
  return {
    id: claim.id,
    root: claimRoot(manifest),
    record: jsonBytes(manifest),
    observations: jsonBytes(observations()),
  };
});
type Pending = ReturnType<typeof stageClaim>;
const writeClaims = Effect.fnUntraced(function* (store: RunStoreShape, pending: Pending[]) {
  const results = yield* Effect.all(pending, { concurrency: 8 });
  const claims = results.filter((claim) => claim !== undefined);
  if (!claims.length) return [];
  const blobs: Uint8Array[] = [];
  const positions = claims.map(({ id, root, record, observations }) => {
    const manifestIndex = blobs.length;
    blobs.push(record);
    const observationsIndex = blobs.length;
    blobs.push(observations);
    return { id, root, manifestIndex, observationsIndex };
  });
  const ids = store.putMany
    ? yield* store.putMany(blobs)
    : yield* Effect.forEach(blobs, (blob) => store.put(blob), { concurrency: 8 });
  const entries: ClaimEntry[] = [];
  for (const { id, root, manifestIndex, observationsIndex } of positions) {
    const record = ids[manifestIndex];
    const observations = ids[observationsIndex];
    if (!record || !observations) return yield* problem("Missing claim proof");
    entries.push({ id, root, record, observations });
  }
  return entries;
});
export const stageClaims = Effect.fn("tenet.check.stageClaims")(function* (
  run: Run,
  doc: ChecklistDoc,
) {
  const select = observationIndex(doc);
  const originRoots = originReader(run);
  const ctx: Inputs = { ...run, policyCache: new Map() };
  const carried = new Set<Digest>();
  const staged = new Map<Digest, ClaimEntry>();
  const pending = [];
  const rules = new Map(run.plan.claims.map((rule) => [rule.id, rule]));
  for (const claim of doc.claims) {
    const rule = rules.get(claim.id);
    if (!rule) return yield* problem("Unknown claim");
    if (!reusable(claim)) continue;
    if (!claim.origin) {
      pending.push(stageClaim(ctx, select, claim, rule));
      continue;
    }
    const entry = (yield* originRoots(claim.origin.run)).get(claim.id);
    if (!entry || entry.root !== claim.dependencies) return yield* problem("Invalid origin proof");
    carried.add(entry.observations).add(entry.record);
    staged.set(claim.id, entry);
  }
  for (const entry of yield* writeClaims(run.store, pending)) staged.set(entry.id, entry);
  const entries: ClaimEntry[] = [];
  const claims = doc.claims.map((claim) => {
    const entry = staged.get(claim.id);
    if (!entry) return claim;
    entries.push(entry);
    return claim.origin ? claim : { ...claim, dependencies: entry.root };
  });
  if (carried.size) yield* run.store.stage(run.lease, [...carried]);
  const roots: Roots = { claims: entries, rows: rowRoots(run.plan, entries) };
  return { doc: { ...doc, claims }, dependencyRoots: yield* run.store.put(jsonBytes(roots)) };
});
