import { recorded } from "./receipts.ts";
import { defineTask } from "@earendil-works/pi-durable";
import { durable } from "./errors.ts";
import { type Context, Effect } from "effect";
import { problem, decode, verifyReceipt, type Claim, type ReviewJob } from "../check/index.ts";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import { apply, type Call, submit } from "./document.ts";
import { publish } from "./delivery.ts";
import { logical } from "./results.ts";
import { handle, resolve, pendingProbes } from "./handles.ts";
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
  const claims =
    claim || c.batch
      ? c.job.probes.menu.consumers
          .filter(
            (x) => x.target === target && x.use === "context" && (!claim || x.claim === claim.id),
          )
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
function permitted(c: Call, target: Digest) {
  if (!c.batch && c.doc.activity.targets.includes(target)) return true;
  return c.job.probes.menu.consumers.some((x) => x.target === target && allowed(c, x.claim));
}
export function receiptTask({
  job,
  services,
}: {
  job: ReviewJob;
  services: Context.Context<never>;
}) {
  const run = Effect.runPromiseWith(services);
  return defineTask<Digest, { phase: "receive" }, null>({
    name: "tenet.receipt",
    version: 1,
    initial: () => ({ phase: "receive" }),
    phases: {
      receive: async ({ input }, runtime, context) => {
        const op = await run(
          job.probes.await(input).pipe(Effect.flatMap((state) => job.commitProbe(input, state))),
          { signal: context.abortSignal },
        );
        await runtime.commit(async (tx) => {
          const { reply } = await apply(tx, job, op);
          if (!reply.ok)
            return {
              status: "terminal",
              outcome: { status: "failed", error: { message: "Probe refused" } },
            };
          return { status: "terminal", outcome: { status: "completed", result: null } };
        }, context);
      },
    },
    abort: (task, runtime, context) =>
      runtime.commit(
        () => ({ status: "terminal", outcome: { status: "aborted", reason: task.kind } }),
        context,
      ),
  });
}
type Receipts = ReturnType<typeof receiptTask>;
const runTarget = Effect.fnUntraced(function* (
  c: Call,
  target: Digest,
  wait: boolean,
  receipts: Receipts,
) {
  const known = c.doc.settledProbes.find((x) => x.target === target);
  if (known) return { state: "settled" as const, object: known.object };
  const probes = c.job.probes;
  const state = yield* (wait ? probes.await(target) : probes.start(target)).pipe(
    Effect.mapError((e) => problem(e.message)),
  );
  if (state.state !== "settled") {
    yield* durable(() =>
      c.api.createTask(
        receipts,
        target,
        { key: target, ownership: { kind: "conversation" } },
        c.context,
      ),
    );
    return { state: state.state };
  }
  const outcome = yield* submit(c, yield* c.job.commitProbe(target, state));
  const record = outcome.doc.settledProbes.find((x) => x.target === target);
  if (!record || record.object !== state.object) return yield* problem("Probe refused");
  if (c.doc.version < outcome.doc.version) c.doc = outcome.doc;
  return { state: "settled" as const, object: record.object };
});
const summary = Effect.fnUntraced(function* (
  c: Call,
  id: Digest,
  wait: boolean,
  receipts: Receipts,
) {
  const target = handle(c.job.probes.menu.targets, id, "P");
  const status = yield* runTarget(c, id, wait, receipts);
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
  if ("pending" in input)
    return pendingProbes(c.job, c.doc).flatMap(({ id }) => {
      const t = resolve(targets, id);
      return t && permitted(c, t.id) ? [t.id] : [];
    });
  const ids = new Set<Digest>();
  for (const ref of "target" in input ? [input.target] : input.targets) {
    const t = resolve(targets, ref);
    if (!t) return "Unknown probe";
    if (!permitted(c, t.id)) return "Unlinked target";
    if (ids.has(t.id)) return "Duplicate probe";
    ids.add(t.id);
  }
  return [...ids];
}
export const probe = Effect.fn("tenet.review.probe")(function* (
  c: Call,
  raw: unknown,
  receipts: Receipts,
) {
  const input = yield* decode(Probe, raw);
  const ids = selected(c, input);
  if (typeof ids === "string") return yield* problem(ids);
  if ("target" in input && ids[0]) {
    const { state } = yield* runTarget(c, ids[0], input.wait, receipts);
    if (state !== "settled") return result({ target: input.target, state, complete: false });
    return yield* receipt(c, ids[0]);
  }
  const items = yield* Effect.forEach(
    ids,
    (id) =>
      summary(c, id, input.wait, receipts).pipe(
        Effect.catch((e) =>
          Effect.succeed({
            target: handle(c.job.probes.menu.targets, id, "P"),
            state: "error",
            error: e.message,
          }),
        ),
      ),
    { concurrency: "unbounded" },
  );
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

export function startRequired({ c, receipts }: { c: Call; receipts: Receipts }) {
  const ids = selected(c, { pending: true, wait: false });
  if (typeof ids === "string") return Effect.fail(problem(ids));
  return Effect.forEach(ids, (id) => runTarget(c, id, false, receipts).pipe(Effect.result), {
    concurrency: "unbounded",
  });
}
