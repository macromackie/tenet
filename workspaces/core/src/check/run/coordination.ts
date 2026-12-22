import type { Assess } from "../maintenance/assessment.ts";
import type { CheckDiagnostics, Timings } from "../checklist/diagnostics.ts";
import { Effect, Context, Layer, Queue, Stream, type Scope } from "effect";
import type { Project, ChecklistPlan } from "../../contracts/index.ts";
import type { Digest } from "../../snapshot/index.ts";
import type { Probes, ProbeState } from "../../tools/index.ts";
import { failure } from "../evidence/check-errors.ts";
import type { Archive, Lease, EntryLink } from "../history/sealed-run.ts";
import type { ChecklistDoc } from "../checklist/checklist-document.ts";
import type { Reply, Spend } from "../evidence/evidence-records.ts";
import type { Op } from "../checklist/commands.ts";
import type { Verifier } from "../evidence/verifier.ts";
import type { Fx, RunStoreShape } from "../history/run-store.ts";

type Settled = Extract<ProbeState, { state: "settled" }>;
export type ProbeItem = { target: Digest; settled: Settled };
type ProgressShape = { emit(doc: ChecklistDoc): Fx<void> };
export type ReviewJob = {
  lease: Lease;
  project: Project;
  plan: ChecklistPlan;
  initial: ChecklistDoc;
  triggers?: readonly Pick<ChecklistDoc["findings"][number], "claims" | "location">[] | undefined;
  probes: Probes;
  store: RunStoreShape;
  progress: ProgressShape;
  previous: Archive | null;
  commitProbes: (items: readonly ProbeItem[]) => Fx<readonly Op[]>;
};
export type Session = {
  resumeTargets?: readonly Digest[];
  timings?: () => Timings["requests"];
  diagnostics?: () => CheckDiagnostics | null;
  snapshot(): Fx<ChecklistDoc>;
  commit(op: Op): Fx<Reply>;
  commitBatch: (ops: readonly Op[]) => Fx<readonly Reply[]>;
  opening?(doc: ChecklistDoc): { open: readonly object[]; probes: readonly string[] };
  coordinate(content: string): Fx<void>;
  assess?: Assess;
  stop(): Fx<Spend>;
  close(): Fx<readonly EntryLink[]>;
};
export type CoordinatorShape = {
  verifier: Verifier;
  maxWallMs: number;
  maxUsd?: number;
  maxTokens?: number;
  sanitize?(text: string): string;
  count(text: string): number;
  open(job: ReviewJob): Fx<Session, Scope.Scope>;
};
export class Coordinator extends Context.Service<Coordinator, CoordinatorShape>()(
  "tenet/check/Coordinator",
) {}
export class Progress extends Context.Service<Progress, ProgressShape>()("tenet/check/Progress") {}
export const silent = Layer.succeed(Progress, { emit: () => Effect.void });
export const trackProbes = Effect.fnUntraced(function* (source: Probes) {
  const starts = yield* Queue.make<Digest>();
  const requested = new Set<Digest>();
  let joins = 0;
  function track(id: Digest) {
    if (requested.has(id)) joins++;
    else {
      requested.add(id);
      Queue.offerUnsafe(starts, id);
    }
  }
  const probes: Probes = {
    ...source,
    peek: (id) => source.peek(id),
    drain: () => source.drain(),
    start: (id) =>
      Effect.suspend(() => {
        track(id);
        return source.start(id);
      }),
    await: (id) =>
      Effect.suspend(() => {
        track(id);
        return source.await(id);
      }),
  };
  const watch = Effect.fnUntraced(function* (target: Digest) {
    const settled = yield* source.await(target).pipe(Effect.mapError(failure));
    return { target, settled };
  });
  const arrivals = Stream.fromQueue(starts).pipe(
    Stream.mapEffect(watch, { concurrency: "unbounded", unordered: true }),
  );
  return { probes, arrivals, requested, joins: () => joins };
});
