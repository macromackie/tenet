import { Effect, Latch, Option, Schema as S } from "effect";
import { ChecklistPlan, type Project } from "../contracts/index.ts";
import { StandardSummary } from "../check/index.ts";
import { Digest, fingerprint, hashBytes } from "../snapshot/index.ts";
import {
  Limits,
  matchesHeader,
  ProbeReceipt,
  ProbeState,
  ToolReadError,
  type EmbeddedExecution,
  type ProbeStore,
} from "../tools/index.ts";

export const Init = S.Struct({
  type: S.Literal("init"),
  root: S.NonEmptyString,
  base: S.NullOr(S.String),
  expectedHeadId: Digest,
  expectedBaseId: Digest,
  revision: Digest,
  plan: ChecklistPlan,
  fresh: S.Boolean,
  limits: Limits,
  deadlineMs: S.Natural,
});
export type Init = typeof Init.Type;

export function frozen(project: Project) {
  const { revision, head, base, seed, comparisonGaps } = project;
  return {
    base: revision.baseSha === revision.headSha ? null : revision.baseSha,
    expectedHeadId: head.snapshot.id,
    expectedBaseId: base.snapshot.id,
    revision: fingerprint([
      revision.headSha,
      revision.baseSha,
      revision.changes,
      seed?.snapshot.id ?? null,
      head.policy.digest,
      base.policy.digest,
      comparisonGaps,
    ]),
  };
}

const Job = S.Union([
  Init,
  S.Struct({ type: S.Literal("runProbe"), target: Digest, prior: S.Array(ProbeState) }),
  S.Struct({ type: S.Literal("prewarmClaims"), openClaims: S.Array(Digest) }),
  S.Struct({ type: S.Literal("standardEvidence") }),
  S.Struct({ type: S.Literal("warmStatus"), fresh: S.Boolean }),
]);
export type Job = typeof Job.Type;
const Command = S.Union([
  S.Struct({ id: S.Natural, job: Job }),
  S.Struct({ type: S.Literal("cancel"), id: S.Natural }),
  S.Struct({ type: S.Literal("shutdown") }),
]);
export const command = S.decodeUnknownOption(Command, { onExcessProperty: "error" });
export type Request = Extract<typeof Command.Type, { job: Job }>;

const summary = S.Struct({ key: Digest, data: S.Uint8Array });
const result = { id: S.Natural, summaryCount: S.Natural };
const Frame = S.Union([
  S.Struct({ type: S.Literal("summaries"), id: S.Natural, entries: S.Array(summary) }),
  S.Struct({ type: S.Literal("failure"), id: S.Natural }),
  S.Struct({ type: S.Literal("ready"), ...result, pid: S.Natural }),
  S.Struct({ type: S.Literal("complete"), ...result }),
  S.Struct({
    type: S.Literal("standardEvidence"),
    ...result,
    plan: Digest,
    entries: S.Array(S.Struct({ claim: Digest, summary: StandardSummary })),
  }),
  S.Struct({
    type: S.Literal("probeResult"),
    ...result,
    receiptBytes: S.Uint8Array.check(S.isMinLength(1)),
  }),
]);
export const frame = S.decodeUnknownOption(Frame, { onExcessProperty: "error" });
export type Frame = typeof Frame.Type;

export function unavailable(cause?: unknown) {
  return new ToolReadError({ message: "Analysis process unavailable", cause });
}

type Execute = NonNullable<(typeof EmbeddedExecution)["Service"]["run"]>;
type Header = Parameters<Execute>[0];
const utf8 = new TextDecoder("utf-8", { ignoreBOM: true });
const decode = S.decodeUnknownEffect(S.fromJsonString(ProbeReceipt), { onExcessProperty: "error" });

export const acceptReceipt = Effect.fnUntraced(function* (
  store: ProbeStore,
  expected: Header,
  data: Uint8Array,
) {
  const receipt = yield* decode(utf8.decode(data)).pipe(Effect.mapError(unavailable));
  if (
    receipt.exit !== null ||
    receipt.stdout ||
    receipt.stderr ||
    !matchesHeader(receipt, expected)
  )
    return yield* unavailable();
  const object = hashBytes(data);
  if ((yield* store.put(data)) !== object)
    return yield* new ToolReadError({ message: "Receipt object hash mismatch" });
  return { state: "settled", receipt, object, hit: false } as const;
});

const priority = { init: 0, runProbe: 1, standardEvidence: 2, prewarmClaims: 3, warmStatus: 4 };

export function send(message: Frame) {
  return Effect.try({ try: () => process.send?.(message), catch: unavailable });
}

export function batches() {
  const entries = new Map<Digest, Buffer>();
  const emit = (key: Digest, data: Buffer) => entries.set(key, data);
  const flush = Effect.fnUntraced(function* (id: number) {
    const count = entries.size;
    const batch = [];
    let size = 0;
    for (const [key, data] of entries) {
      batch.push({ key, data });
      size += data.length;
      if (batch.length >= 128 || size >= 256 * 1024) {
        yield* send({ type: "summaries", id, entries: batch.splice(0) });
        size = 0;
      }
    }
    if (batch.length) yield* send({ type: "summaries", id, entries: batch });
    entries.clear();
    return count;
  });
  return { emit, flush };
}

export function mailbox() {
  const pending: Request[] = [];
  const ready = Latch.makeUnsafe();
  const stopped = Latch.makeUnsafe();
  let current: { id: number; cancel: Latch.Latch } | undefined;
  const stop = () => {
    Latch.openUnsafe(stopped);
  };
  function enqueue(raw: unknown) {
    const parsed = command(raw);
    if (Option.isNone(parsed)) return stop();
    const message = parsed.value;
    if ("job" in message) {
      pending.push(message);
      Latch.openUnsafe(ready);
    } else if (message.type === "shutdown") stop();
    else if (current?.id === message.id) Latch.openUnsafe(current.cancel);
    else {
      const index = pending.findIndex((m) => m.id === message.id);
      if (index >= 0) pending.splice(index, 1);
    }
  }
  const next = Effect.gen(function* () {
    if (!pending.length) yield* ready.await;
    yield* ready.close;
    yield* Effect.yieldNow;
    pending.sort((a, b) => priority[a.job.type] - priority[b.job.type]);
    const request = pending.shift();
    if (!request) return;
    current = { id: request.id, cancel: yield* Latch.make() };
    return { request, cancelled: current.cancel.await };
  });
  process.on("message", enqueue);
  process.on("disconnect", stop);
  return {
    next,
    stopped: stopped.await,
    close() {
      process.off("message", enqueue);
      process.off("disconnect", stop);
    },
  };
}
