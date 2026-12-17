import { recorded } from "./receipts.ts";
import { Effect } from "effect";
import { problem, decode, verifyReceipt, type Claim } from "../check/index.ts";
import type { Digest } from "../snapshot/index.ts";
import { type Call, submit } from "./document.ts";
import { publish } from "./delivery.ts";
import { logical } from "./results.ts";
import { handle, resolve } from "./handles.ts";
import { Probe, result } from "./protocol.ts";

function assignment(c: Call, id: Digest) {
  return c.job.probes.menu.consumers.filter((x) => x.claim === id).map((x) => x.target);
}
export function allowed(c: Call, id: Digest) {
  if (c.batch && !c.batch.parts.some((p) => p.claim === id)) return;
  return c.doc.claims.find((x) => x.id === id && !x.settled);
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
  const claims = c.job.probes.menu.consumers
    .filter((x) => x.target === target && x.use === "context" && (!claim || x.claim === claim.id))
    .flatMap((x) => allowed(c, x.claim) ?? []);
  const request = { target, cursor, claim: claim?.id ?? null };
  const side = claims[0]?.cell.endsWith("/base") ? "base" : "head";
  return yield* publish(
    c,
    { kind: "probe", claims, side, request, source: r.inputs, receipt: record.object },
    yield* logical(data, r.gaps),
    cursor,
  );
});
export const probe = Effect.fn("tenet.review.probe")(function* (c: Call, raw: unknown) {
  const { target: ref, wait } = yield* decode(Probe, raw);
  const target = resolve(c.job.probes.menu.targets, ref)?.id;
  if (!target) return yield* problem("Unknown probe");
  if (!c.job.probes.menu.consumers.some((x) => x.target === target && allowed(c, x.claim)))
    return yield* problem("Unlinked target");
  if (!c.doc.settledProbes.some((x) => x.target === target)) {
    const probes = c.job.probes;
    const state = yield* (wait ? probes.await(target) : probes.start(target)).pipe(
      Effect.mapError((e) => problem(e.message)),
    );
    if (state.state !== "settled")
      return result({ target: ref, state: state.state, complete: false });
    const outcome = yield* submit(c, yield* c.job.commitProbe(target, state));
    if (!outcome.reply.ok) return yield* problem("Probe refused");
    c.doc = outcome.doc;
  }
  return yield* receipt(c, target);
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
