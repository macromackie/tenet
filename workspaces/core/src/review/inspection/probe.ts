import { claimById } from "../journal/checklist-index.ts";
import { recorded } from "./probe-receipts.ts";
import { Effect } from "effect";
import { problem, decode, reduce, verifyReceipt, type Claim } from "../../check/index.ts";
import { fingerprint, type Digest } from "../../snapshot/index.ts";
import { submitBatch } from "../journal/pi-document.ts";
import { publish } from "./deliver-result.ts";
import { logical } from "./results.ts";
import { handle, resolve, permittedProbes, menuIndex } from "../journal/handles.ts";
import { Probe, result, type Call } from "../journal/protocol.ts";

function assignment(c: Call, id: Digest) {
  return (menuIndex(c.job).byClaim.get(id) ?? []).map((x) => x.target);
}
export function allowed(c: Call, id: Digest) {
  if (c.batch && !c.batch.parts.some((p) => p.claim === id)) return;
  const claim = claimById(c.doc, id);
  return claim?.settled ? undefined : claim;
}

const receipt = Effect.fnUntraced(function* (c: Call, target: Digest, claim?: Claim, cursor = 0) {
  const record = c.doc.settledProbes.find((x) => x.target === target);
  if (!record) return yield* problem("Await the linked target first");
  const r = yield* verifyReceipt(c.job.store, target, record.object);
  const data = {
    items: recorded(r),
    target: handle(c.job.probes.menu.targets, target, "P"),
    state: "settled",
    result: r.result,
    covered: r.covered,
    coveredCount: r.covered.length,
    receipt: record.object,
  };
  const claims =
    claim || c.batch
      ? (menuIndex(c.job).byTarget.get(target) ?? [])
          .filter((x) => x.use === "context" && (!claim || x.claim === claim.id))
          .flatMap((x) => allowed(c, x.claim) ?? [])
      : [];
  const request = { target, cursor, claim: claim?.id ?? null };
  const side = claims[0]?.cell.endsWith("/base") ? "base" : "head";
  return yield* publish(
    c,
    { kind: "probe", claims, side, request, source: r.inputs, receipt: record.object },
    yield* logical(data, r.gaps),
    cursor,
  );
});
const runTarget = Effect.fnUntraced(function* (c: Call, target: Digest, wait: boolean) {
  const known = c.doc.settledProbes.find((x) => x.target === target);
  if (known) return { state: "settled" as const, object: known.object };
  const probes = c.job.probes;
  const state = yield* (wait ? probes.await(target) : probes.start(target)).pipe(
    Effect.mapError((e) => problem(e.message)),
  );
  if (state.state !== "settled") return { state: state.state };
  return { state: state.state, object: state.object, settled: state };
});
const request = Effect.fnUntraced(function* (c: Call, id: Digest, wait: boolean) {
  return { id, outcome: yield* Effect.result(runTarget(c, id, wait)) };
});
type TargetResult = Effect.Success<ReturnType<typeof request>>;
function pendingWrites(c: Call, results: readonly TargetResult[]) {
  const ready = [];
  const background: Digest[] = [];
  const required = new Set(c.doc.activity.targets);
  for (const { id, outcome } of results) {
    if (outcome._tag === "Failure") continue;
    const { state, settled } = outcome.success;
    if (settled) ready.push({ target: id, settled });
    if (state !== "settled" && !required.has(id)) background.push(id);
  }
  return { ready, background };
}
const collect = Effect.fnUntraced(function* (c: Call, ids: readonly Digest[], wait: boolean) {
  const results = yield* Effect.forEach(ids, (id) => request(c, id, wait), {
    concurrency: "unbounded",
  });
  const { ready, background } = pendingWrites(c, results);
  if (!ready.length && !background.length) return results;
  const ops = yield* c.job.commitProbes(ready);
  yield* submitBatch(c, ops, background);
  const committed = new Map(c.doc.settledProbes.map((p) => [p.target, p.object]));
  for (const { target, settled } of ready)
    if (committed.get(target) !== settled.object) return yield* problem("Probe refused");
  return results;
});
const summary = Effect.fnUntraced(function* (c: Call, { id, outcome }: TargetResult) {
  const target = handle(c.job.probes.menu.targets, id, "P");
  if (outcome._tag === "Failure") return { target, state: "error", error: outcome.failure.message };
  const status = outcome.success;
  const { state } = status;
  if (status.state !== "settled") return { target, state };
  const receipt = status.object;
  const r = yield* verifyReceipt(c.job.store, id, receipt);
  return {
    target,
    state,
    receipt,
    result: r.result,
    coveredCount: r.covered.length,
    diagnostics: recorded(r).length,
    gaps: r.gaps.length,
  };
});
function selected(c: Call, input: typeof Probe.Type) {
  const { targets } = c.job.probes.menu;
  const permitted = permittedProbes(c);
  if ("pending" in input)
    return reduce.pendingRequiredTargets(c.doc).filter((id) => permitted.has(id));
  const ids = new Set<Digest>();
  for (const ref of "target" in input ? [input.target] : input.targets) {
    const t = resolve(targets, ref);
    if (!t) return "Unknown probe";
    if (!permitted.has(t.id)) return "Unlinked target";
    if (ids.has(t.id)) return "Duplicate probe";
    ids.add(t.id);
  }
  return [...ids];
}
export const probe = Effect.fn("tenet.review.probe")(function* (c: Call, raw: unknown) {
  const input = yield* decode(Probe, raw);
  const ids = selected(c, input);
  if (typeof ids === "string") return yield* problem(ids);
  const results = yield* collect(c, ids, input.wait);
  if ("target" in input && results[0]) {
    const { id, outcome } = results[0];
    if (outcome._tag === "Failure") return yield* outcome.failure;
    const { state } = outcome.success;
    if (state !== "settled") return result({ target: input.target, state, complete: false });
    return yield* receipt(c, id);
  }
  const items = yield* Effect.forEach(results, (item) => summary(c, item), {
    concurrency: "unbounded",
  });
  const complete = items.every((item) => item.state === "settled");
  const claims = c.doc.claims.filter((x) => c.batch?.parts.some((p) => p.claim === x.id));
  const query = {
    kind: "probe" as const,
    side: "head" as const,
    claims,
    source: fingerprint(items),
    receipts: items.flatMap((item) => ("receipt" in item ? [item.receipt] : [])),
    request: input,
  };
  return yield* publish(c, query, yield* logical({ items, complete, total: items.length }));
});
export const readProbe = Effect.fnUntraced(function* (
  c: Call,
  claim: Claim,
  ref: string,
  cursor?: number,
) {
  const target = resolve(c.job.probes.menu.targets, ref)?.id;
  if (!target || !assignment(c, claim.id).includes(target))
    return yield* problem("Unlinked target");
  return yield* receipt(c, target, claim, cursor);
});

export function startRequired(c: Call) {
  return collect(c, reduce.pendingRequiredTargets(c.doc), false);
}
