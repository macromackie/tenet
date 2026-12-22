import { Effect, Context, Request, RequestResolver, type Scope } from "effect";
import type { Project, ChecklistPlan } from "../../contracts/index.ts";
import {
  type Digest,
  type Manifest,
  hashBytes,
  type DerivedSummaryReader,
  jsonBytes,
} from "../../snapshot/index.ts";
import { type ProbeStore, ProbeReceipt, ToolReadError } from "../../tools/index.ts";
import { parse, problem, type CheckError } from "../evidence/check-errors.ts";
import type { Archive, Lease, PriorClaim, Publication, Roots } from "./sealed-run.ts";
import type { ChecklistDoc } from "../checklist/checklist-document.ts";
import type { CheckReport } from "./report-schemas.ts";

export type Fx<A, R = never> = Effect.Effect<A, CheckError, R>;
export type RunStoreShape = {
  counters?(): {
    archiveLoads: number;
    decodes: number;
    objects: number;
    blake3Bytes: number;
    summaryHits: number;
    summaryMisses?: Readonly<Record<string, number>>;
    packWrites: number;
    originChecks: number;
    fsyncs: number;
  };
  beginCheck?(): Fx<void, Scope.Scope>;
  verifiedProof?(archive: Archive): { doc: ChecklistDoc; roots: Roots } | undefined;
  verifiedReceipt?(object: Digest): ProbeReceipt | undefined;
  rememberProbes(bindings: ChecklistDoc["settledProbes"]): Fx<void>;
  // Omit misses. Each key must match the receipt in its verified producer archive.
  lookupProbes(keys: readonly Digest[]): Fx<ReadonlyMap<Digest, Digest>>;
  get(digest: Digest): Fx<Uint8Array>;
  put(data: Uint8Array): Fx<Digest>;
  putMany?(items: readonly Uint8Array[]): Fx<readonly Digest[]>;
  putSources(data: ReadonlyMap<Digest, Uint8Array>): Fx<Digest>;
  baseline(run: string, trust: Digest): Fx<Manifest>;
  read(run: string): Fx<Archive, Scope.Scope>;
  resolve(target: string): Fx<{ run: string; finding: string | null; claims: readonly Digest[] }>;
  copy(archive: Archive): Fx<string | null, Scope.Scope>;
  latest(): Fx<string | null>;
  rechecks?(head: Digest): Fx<readonly Archive[]>;
  priorAudit?(match: { request: Digest } | { cohort: Digest }): Fx<Archive | null, Scope.Scope>;
  priors(plan: ChecklistPlan, previous?: Archive | null): Fx<readonly PriorClaim[]>;
  acquire(
    identity: Digest,
    fresh: boolean,
    timing: Pick<Lease, "startedMs" | "deadlineMs">,
  ): Fx<Lease | { joined: CheckReport }, Scope.Scope>;
  closeJournal?(lease: Lease, closed: Pick<Publication, "doc" | "entries">): Fx<void>;
  stage(lease: Lease, objects: readonly Digest[]): Fx<void>;
  publish(lease: Lease, value: Publication): Fx<CheckReport>;
  packet?(lease: Lease, value?: Digest): Fx<Digest | null>;
};
export type HistoryReader = Pick<RunStoreShape, "read" | "resolve" | "latest" | "copy">;
export type PublishedHistoryReader = {
  readonly summaries: DerivedSummaryReader;
  latest(): Fx<Archive | null, Scope.Scope>;
  read(run: string): Fx<Archive, Scope.Scope>;
};
export type AnalysisEngineShape = {
  prewarmClaims(input: {
    project: Project;
    plan: ChecklistPlan;
    openClaims: readonly Digest[];
  }): Effect.Effect<void>;
  warmStatus(input: { project: Project; plan: ChecklistPlan; fresh: boolean }): Effect.Effect<void>;
};
export class AnalysisEngine extends Context.Service<AnalysisEngine, AnalysisEngineShape>()(
  "tenet/check/AnalysisEngine",
) {}
export class RunStore extends Context.Service<RunStore, RunStoreShape>()("tenet/check/RunStore") {}
function toolError(e: CheckError) {
  return new ToolReadError({ message: e.message, cause: e });
}
export const verifyReceipt = Effect.fn("tenet.check.receipt")(function* (
  store: Pick<RunStoreShape, "get" | "verifiedReceipt">,
  key: Digest,
  object: Digest,
) {
  const known = store.verifiedReceipt?.(object);
  if (known?.key === key) return known;
  const raw = yield* store.get(object);
  const receipt = yield* parse(ProbeReceipt, raw);
  if (receipt.key !== key || hashBytes(raw) !== object || hashBytes(jsonBytes(receipt)) !== object)
    return yield* problem("Receipt mismatch");
  yield* verifyArtifacts(store, receipt);
  return receipt;
});
const verifyArtifacts = Effect.fnUntraced(function* (
  store: Pick<RunStoreShape, "get">,
  receipt: ProbeReceipt,
) {
  for (const a of [receipt.stdout, receipt.stderr])
    if (a) {
      const data = yield* store.get(a.digest);
      if (hashBytes(data) !== a.digest || data.length !== a.kept)
        return yield* problem("Missing probe artifact");
    }
});
type Registration = Request.Request<void, CheckError> & { target: Digest; object: Digest };
const register = Request.of<Registration>();
function rememberReceipts(store: RunStoreShape): ProbeStore["remember"] {
  const resolver = RequestResolver.make<Registration>(
    Effect.fnUntraced(function* (entries) {
      const bindings = entries.map(({ request: { target, object } }) => ({
        target,
        object,
        hit: false,
      }));
      yield* store.rememberProbes(bindings);
      for (const entry of entries) yield* Request.succeed(entry, undefined);
    }),
  );
  return (target, object) =>
    Effect.request(register({ target, object }), resolver).pipe(Effect.mapError(toolError));
}
export function probeStore(
  store: RunStoreShape,
  { bypass = [] }: { bypass?: readonly Digest[] | undefined } = {},
): ProbeStore {
  const excluded = new Set(bypass);
  const getMany = Effect.fnUntraced(function* (keys: readonly Digest[]) {
    const targets = keys.filter((key) => !excluded.has(key));
    const found = new Map<Digest, ProbeReceipt>();
    if (!targets.length) return found;
    const batch = yield* store.lookupProbes(targets);
    for (const key of targets) {
      const object = batch.get(key);
      if (!object) continue;
      const receipt = yield* verifyReceipt(store, key, object).pipe(
        Effect.catch(() => Effect.succeed(null)),
      );
      if (receipt) found.set(key, receipt);
    }
    return found;
  }, Effect.mapError(toolError));
  return {
    getMany,
    get: (key) => getMany([key]).pipe(Effect.map((found) => found.get(key) ?? null)),
    put: (data) => store.put(data).pipe(Effect.mapError(toolError)),
    remember: rememberReceipts(store),
  };
}

export const emptyCounters: ReturnType<NonNullable<RunStoreShape["counters"]>> = {
  archiveLoads: 0,
  decodes: 0,
  objects: 0,
  blake3Bytes: 0,
  summaryHits: 0,
  packWrites: 0,
  originChecks: 0,
  fsyncs: 0,
};
