import { Schema as S } from "effect";
import { Digest, fingerprint, type Json } from "../../snapshot/index.ts";
import { ProbeReceipt } from "../../tools/index.ts";
import { Batch, ChecklistDoc, PriorFailure, RunEnd } from "./checklist-document.ts";
import { Part, Spend, Gap, Evidence, Origin, Why, Decision } from "../evidence/evidence-records.ts";
import { decode } from "../evidence/check-errors.ts";
import { Consultation, Delivery } from "../evidence/consultation-records.ts";

const Startup = S.Union([
  S.Struct({
    kind: S.Literal("unaffected"),
    claim: Digest,
    reason: S.NonEmptyString,
    proof: Digest,
  }),
  S.Struct({
    kind: S.Literal("reuse"),
    claim: Digest,
    origin: Origin,
    dependencies: Digest,
    refs: S.Array(Evidence),
  }),
  S.Struct({
    kind: S.Literal("invalidate"),
    claim: Digest,
    why: S.Array(Why),
    failure: S.optionalKey(PriorFailure),
    gaps: S.optionalKey(S.Array(Gap)),
  }),
]);
export type Startup = typeof Startup.Type;
const Hit = S.Struct({ target: Digest, object: Digest, receipt: ProbeReceipt });
export const Command = S.Union([
  Startup,
  S.Struct({
    kind: S.Literal("prepare"),
    entries: S.Array(Startup),
    hits: S.optionalKey(S.Array(Hit)),
  }),
  S.Struct({ kind: S.Literal("meter"), spend: Spend }),
  S.Struct({ kind: S.Literal("begin"), parts: S.Array(Part) }),
  S.Struct({ kind: S.Literal("gap"), gap: Gap, part: S.NullOr(Part) }),
  S.Struct({
    kind: S.Literal("replay"),
    source: S.NonEmptyString,
    seal: Digest,
    proof: ChecklistDoc,
    escalation: S.optionalKey(S.Boolean),
  }),
  S.Struct({ kind: S.Literal("assign"), batch: Batch }),
  S.Struct({
    kind: S.Literal("settleBatch"),
    batch: S.NonEmptyString,
    answer: S.NullOr(S.Natural),
    expired: S.Boolean,
  }),
  S.Struct({ kind: S.Literal("consult"), consultation: Consultation }),
  S.Struct({
    kind: S.Literal("observe"),
    evidence: S.Array(Evidence),
    delivery: S.optionalKey(Delivery),
    consultations: S.optionalKey(S.Array(Consultation)),
  }),
  S.Struct({
    kind: S.Literal("probe"),
    target: Digest,
    object: Digest,
    receipt: ProbeReceipt,
    hit: S.Boolean,
  }),
  S.Struct({ kind: S.Literal("report"), batch: S.NonEmptyString, decisions: S.Array(Decision) }),
  S.Struct({
    kind: S.Literal("update"),
    accept: S.Array(S.NonEmptyString),
    decide: S.Array(Decision),
    reopen: S.Array(Part),
  }),
  S.Struct({
    kind: S.Literal("finish"),
    accept: S.Array(S.NonEmptyString),
    decide: S.Array(Decision),
  }),
  S.Struct({
    kind: S.Literal("close"),
    failures: S.optionalKey(S.Array(PriorFailure)),
    emptyBase: S.optionalKey(S.Boolean),
    end: RunEnd,
    gaps: S.Array(Gap),
  }),
]);
export type Command = typeof Command.Type;
export const Op = S.Struct({
  key: Digest,
  args: Digest,
  actor: S.Literals(["host", "root", "worker"]),
  conversation: S.NullOr(S.Natural),
  task: S.NullOr(S.Natural),
  atMs: S.Natural,
  command: Command,
});
export type Op = typeof Op.Type;
export const validateCommand = (raw: unknown) => decode(Command, raw);
export const validateOp = (raw: unknown) => decode(Op, raw);
type Metadata = Pick<Op, "actor" | "conversation" | "task" | "atMs"> & {
  callId: string | null;
  step: Json;
};
export function operation(
  run: string,
  meta: Metadata,
  command: Command,
  request: Json = command,
): Op {
  const { actor, conversation, task, callId, step, atMs } = meta;
  return {
    key: fingerprint(["op/2", run, actor, conversation, task, callId, step]),
    args: fingerprint(request),
    actor,
    conversation,
    task,
    atMs,
    command,
  };
}
export function host(run: string, command: Command, atMs: number, step: Json = command) {
  return operation(
    run,
    { actor: "host", conversation: null, task: null, callId: null, step, atMs },
    command,
  );
}
