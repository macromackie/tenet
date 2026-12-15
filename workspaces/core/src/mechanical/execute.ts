import { Effect, Schema, Semaphore } from "effect";
import { Limits, SandboxService } from "../sandbox/index.ts";
import type * as C from "../contracts/index.ts";
import * as E from "../evidence/index.ts";
import * as K from "../kernel/index.ts";
import { assess, unverified } from "./assess.ts";
import { embedded } from "./embedded.ts";
import { isExample, prerequisites } from "./examples.ts";
import { containment, hazardTests, type Inspection } from "./hazards.ts";
import { decode, type MechanicalError } from "./errors.ts";
import type { Execution, Job } from "./index.ts";
import { progress, summary, type NativeExecution } from "./summary.ts";
import { executeTarget } from "./native.ts";
import { check } from "./tracing.ts";
import { commandTarget, groupTargets, select, type Subject, type Target } from "./targets.ts";

type Check = { name: string; result: E.ObligationAssessment };

function combine(item: C.Obligation, structural: E.ObligationAssessment, checks: Check[]) {
  if (!checks.length) return structural;
  const failures: C.Defect[] = [];
  const gaps: string[] = [];
  const evidence = [];
  const deps = new Map<K.Digest, K.Dependency>();
  let reused = true;
  for (const { name, result } of [{ name: item.clause, result: structural }, ...checks]) {
    if (!("proof" in result)) {
      gaps.push(name + " — " + result.reason);
      reused = false;
      continue;
    }
    const { root, value, deps: inputs, reused: cached } = result.proof.trace;
    reused &&= cached;
    evidence.push({ name, id: result.id, root, support: value.support });
    for (const dep of [root, ...inputs]) deps.set(K.queryId(dep.key), dep);
    if (value.gap) gaps.push(name + " — " + value.gap);
    for (const failure of value.failures) {
      if (result === structural) failures.push(failure);
      else failures.push({ ...failure, message: name + " — " + failure.message });
    }
  }
  const { id, subject, requirement } = item;
  const value = { id, failures, gap: gaps.join("\n") || null, support: { subject, evidence } };
  const input = { id, requirement, evidence: K.fingerprint(evidence) };
  const key = { name: "mechanical.combined", version: 1, input };
  const root = { key, hash: K.fingerprint(value) };
  return assess(item, { value, root, deps: [...deps.values()], reused });
}

type Completed = Map<K.Digest, E.ObligationAssessment>;

const inspectEmbedded = Effect.fnUntraced(function* (job: Inspection, subject: Subject) {
  const { item } = subject;
  const structural = yield* embedded(job, subject).pipe(
    Effect.catch((error) => Effect.succeed(unverified(item.id, error.message))),
  );
  if (item.clause === containment && job.inventory.mode !== "reshape")
    return combine(item, structural, yield* hazardTests(job, subject));
  return structural;
});

const supplement = Effect.fnUntraced(function* (
  job: Inspection,
  candidate: C.Obligation,
  completed: Completed,
) {
  if (job.inventory.scope !== "all" || candidate.binding.kind !== "embedded") return;
  const work = Effect.flatMap(select(job, candidate), (subject) => inspectEmbedded(job, subject));
  const result = yield* check(candidate, work);
  completed.set(result.id, result);
  return result;
});

const inspect = Effect.fnUntraced(function* (
  job: Inspection,
  item: C.Obligation,
  completed: Completed,
) {
  const subject = yield* select(job, item);
  const structural = yield* inspectEmbedded(job, subject);
  if (!isExample(item)) return structural;
  const checks = yield* prerequisites(subject, job.project, structural, completed, (candidate) =>
    supplement(job, candidate, completed),
  ).pipe(
    Effect.catch((error) =>
      Effect.succeed([{ name: item.subject, result: unverified(item.id, error.message) }]),
    ),
  );
  return combine(item, structural, checks);
});

function publisher(job: Job, completed: Completed, native: Map<K.Digest, NativeExecution>) {
  const items = new Map(job.inventory.items.map((item) => [item.id, item]));
  return Effect.fnUntraced(function* (result: E.ObligationAssessment) {
    completed.set(result.id, result);
    const item = items.get(result.id);
    const row = item && summary(item, result);
    if (row) native.set(result.id, row);
    if (job.onAssessment) yield* job.onAssessment(result, row);
    yield* job.emit(progress(E.assessmentProgress(result), row));
  });
}

const plan = Effect.fnUntraced(function* (job: Job, item: C.Obligation) {
  if (job.inventory.mode === "reshape") return unverified(item.id, "Preview cannot run commands");
  const subject = yield* select(job, item);
  return yield* commandTarget(job, subject);
});

// Release large package installations as soon as their last consumer finishes.
// Rust tools share their own source tree and can keep compiling during cleanup.
const commands = Effect.fnUntraced(function* (
  job: Inspection,
  targets: Target[],
  publish: ReturnType<typeof publisher>,
) {
  const groups = [...groupTargets(job, targets)];
  const service = yield* SandboxService;
  const rust = ({ tool }: Target) => tool === "cargo" || tool === "clippy" || tool === "rustfmt";
  const compilers = groups.filter(rust);
  const rest = groups.filter((t) => !rust(t));
  const runGroup = (batch: Target[]) =>
    Effect.forEach(
      batch,
      (target) => executeTarget(job, target, publish).pipe(job.focusedWorkers.withPermits(1)),
      { concurrency: job.concurrency, discard: true },
    );
  if (!service.session || !compilers.length || !rest.length) return yield* runGroup(groups);
  const scoped = Effect.flatMap(service.session, (local) =>
    Effect.provideService(runGroup(rest), SandboxService, local),
  );
  yield* Effect.all([runGroup(compilers), Effect.scoped(scoped)], { concurrency: 2 });
});

const concurrencyLimit = Schema.Int.check(Schema.isGreaterThan(0));

const run = Effect.fn("tenet.mechanical.execute")(function* (request: Job) {
  const concurrency = yield* decode(concurrencyLimit, request.concurrency ?? 8);
  // Concurrent containment obligations share the same sandbox capacity.
  const job = { ...request, concurrency, focusedWorkers: yield* Semaphore.make(concurrency) };
  yield* decode(Limits, job.limits);
  const items = job.inventory.items.filter((item) => item.binding.kind !== "semantic");
  yield* Effect.annotateCurrentSpan({ concurrency, obligations: items.length });
  const completed: Completed = new Map();
  const summaries = new Map<K.Digest, NativeExecution>();
  const publish = publisher(job, completed, summaries);
  const ordinary = items.filter((item) => !isExample(item));
  const resolve = Effect.fnUntraced(function* (item: C.Obligation) {
    if (item.binding.kind === "embedded") {
      yield* publish(yield* check(item, inspect(job, item, completed)));
      return;
    }
    const result = yield* plan(job, item).pipe(
      Effect.catch((error) => Effect.succeed(unverified(item.id, error.message))),
    );
    if ("members" in result) return result;
    return yield* publish(yield* check(item, Effect.succeed(result)));
  });
  const plans = yield* Effect.forEach(ordinary, resolve, { concurrency });
  const targets: Target[] = plans.filter((target) => target !== undefined);
  yield* commands(job, targets, publish);
  // Examples share supplementary checks and need the completed command assessments.
  for (const item of items.filter(isExample)) {
    yield* publish(yield* check(item, inspect(job, item, completed)));
  }
  const results = items.map(
    (item) => completed.get(item.id) ?? unverified(item.id, "Missing assessment"),
  );
  yield* Effect.annotateCurrentSpan("status", "finished");
  const native = items.map((item) => summaries.get(item.id)).filter((row) => row !== undefined);
  return { results, native, end: "finished", error: null } satisfies Execution;
});

export function execute(job: Job): Effect.Effect<Execution, MechanicalError, SandboxService> {
  return run(job);
}
