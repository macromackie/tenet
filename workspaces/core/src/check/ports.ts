import type { CheckDiagnostics } from "./diagnostics.ts";
import type { RubricTask, Judgment } from "./assessment.ts";
import { Effect, Context, Layer, type Scope } from "effect";
import type { Project, ChecklistPlan } from "../contracts/index.ts";
import { Digest, hashBytes } from "../snapshot/index.ts";
import {
  type Probes,
  type ProbeStore,
  type ProbeState,
  ProbeReceipt,
  ToolReadError,
} from "../tools/index.ts";
import { parse, problem, type CheckError } from "./errors.ts";
import type { Archive, Lease, PriorClaim, Publication, EntryLink } from "./history.ts";
import type { ChecklistDoc, CheckReport } from "./types.ts";
import type { Reply, Spend } from "./evidence.ts";
import type { Op } from "./commands.ts";
import { bytes, type Verifier } from "./identity.ts";
type Fx<A, R = never> = Effect.Effect<A, CheckError, R>;
export type RunStoreShape = {
  lookupProbe(key: Digest): Fx<Digest | null>;
  rememberProbe(key: Digest, object: Digest): Fx<void>;
  get(digest: Digest): Fx<Uint8Array>;
  put(data: Uint8Array): Fx<Digest>;
  putSources(data: ReadonlyMap<Digest, Uint8Array>): Fx<Digest>;
  read(run: string): Fx<Archive, Scope.Scope>;
  resolve(target: string): Fx<{ run: string; finding: string | null; claims: readonly Digest[] }>;
  copy(archive: Archive): Fx<string | null, Scope.Scope>;
  latest(): Fx<string | null>;
  priorAudit?(match: { request: Digest } | { cohort: Digest }): Fx<Archive | null, Scope.Scope>;
  priors(plan: ChecklistPlan, previous?: Archive | null): Fx<readonly PriorClaim[]>;
  acquire(
    identity: Digest,
    fresh: boolean,
    timing: Pick<Lease, "startedMs" | "deadlineMs">,
  ): Fx<Lease | { joined: CheckReport }, Scope.Scope>;
  stage(lease: Lease, objects: readonly Digest[]): Fx<void>;
  publish(lease: Lease, value: Publication): Fx<CheckReport>;
  packet?(lease: Lease, value?: Digest): Fx<Digest | null>;
};
export type HistoryReader = Pick<RunStoreShape, "read" | "resolve" | "latest" | "copy">;
type Settled = Extract<ProbeState, { state: "settled" }>;
type ProgressShape = { emit(doc: ChecklistDoc): Fx<void> };
export type ReviewJob = {
  lease: Lease;
  project: Project;
  plan: ChecklistPlan;
  initial: ChecklistDoc;
  probes: Probes;
  store: RunStoreShape;
  progress: ProgressShape;
  previous: Archive | null;
  commitProbe: (target: Digest, settled: Settled) => Fx<Op>;
};
export type Assess = (tasks: readonly RubricTask[]) => Fx<readonly Judgment[]>;
export type Session = {
  diagnostics?: () => CheckDiagnostics | null;
  snapshot(): Fx<ChecklistDoc>;
  commit(op: Op): Fx<Reply>;
  opening?(doc: ChecklistDoc): readonly string[];
  coordinate(content: string): Fx<void>;
  assess?: Assess;
  stop(): Fx<Spend>;
  close(): Fx<readonly EntryLink[]>;
};
export type CoordinatorShape = {
  verifier: Verifier;
  authorized: boolean;
  maxWallMs: number;
  maxUsd?: number;
  maxTokens?: number;
  count(text: string): number;
  open(job: ReviewJob): Fx<Session, Scope.Scope>;
};
export class Coordinator extends Context.Service<Coordinator, CoordinatorShape>()(
  "tenet/check/Coordinator",
) {}
export class Progress extends Context.Service<Progress, ProgressShape>()("tenet/check/Progress") {}
export class RunStore extends Context.Service<RunStore, RunStoreShape>()("tenet/check/RunStore") {}
export const silent = Layer.succeed(Progress, { emit: () => Effect.void });
function toolError(e: CheckError) {
  return new ToolReadError({ message: e.message, cause: e });
}
export const verifyReceipt = Effect.fn("tenet.check.receipt")(function* (
  store: Pick<RunStoreShape, "get">,
  key: Digest,
  object: Digest,
) {
  const raw = yield* store.get(object);
  const receipt = yield* parse(ProbeReceipt, raw);
  if (receipt.key !== key || hashBytes(raw) !== object || hashBytes(bytes(receipt)) !== object)
    return yield* problem("Receipt mismatch");
  for (const a of [receipt.stdout, receipt.stderr])
    if (a) {
      const data = yield* store.get(a.digest);
      if (hashBytes(data) !== a.digest || data.length !== a.kept)
        return yield* problem("Missing probe artifact");
    }
  return receipt;
});
export function probeStore(store: RunStoreShape): ProbeStore {
  return {
    get: (key) =>
      store.lookupProbe(key).pipe(
        Effect.flatMap((object) =>
          object
            ? verifyReceipt(store, key, object).pipe(Effect.catch(() => Effect.succeed(null)))
            : Effect.succeed(null),
        ),
        Effect.mapError(toolError),
      ),
    put: (data) => store.put(data).pipe(Effect.mapError(toolError)),
    remember: (key, object) => store.rememberProbe(key, object).pipe(Effect.mapError(toolError)),
  };
}
