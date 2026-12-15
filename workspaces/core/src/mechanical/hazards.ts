import { Deferred, Effect, type Semaphore } from "effect";
import type * as C from "../contracts/index.ts";
import type * as E from "../evidence/index.ts";
import { fingerprint, type Digest } from "../kernel/index.ts";
import { unverified } from "./assess.ts";
import type { Job } from "./index.ts";
import { check } from "./tracing.ts";
import { executeTarget } from "./native.ts";
import { commandTarget, groupTargets, type Subject, type Target } from "./targets.ts";

export const containment = "universal@1#hazard-containment";

const roles: readonly ("containment" | "failure")[] = ["containment", "failure"];

function* focused(subject: Subject) {
  const { cell, clause, requirement } = subject.item;
  for (const hazard of subject.policy.config?.hazard ?? []) {
    if (!hazard.tests) continue;
    for (const role of roles) {
      const identity = { cell, clause, subject: hazard.id + "/" + role, scope: "hazard-test" };
      const item: C.Obligation = {
        ...identity,
        id: fingerprint(identity),
        requirement,
        target: hazard.path,
        binding: { kind: "declared", command: hazard.tests[role] },
      };
      yield { item, entry: hazard.entry };
    }
  }
}

export type Inspection = Job & { concurrency: number; focusedWorkers: Semaphore.Semaphore };

// Start roles in declaration order. A reused or unavailable command can finish
// without launching, so its successor must also be released on completion.
const ordered = Effect.fnUntraced(function* (job: Inspection, targets: Target[]) {
  const commands = [];
  let wait = Effect.void;
  for (const group of groupTargets(job, targets)) {
    const started = yield* Deferred.make<void>();
    const onStart = Effect.asVoid(Deferred.succeed(started, undefined));
    commands.push({ group, wait, onStart });
    wait = Deferred.await(started);
  }
  return commands;
});

export const hazardTests = Effect.fnUntraced(function* (job: Inspection, subject: Subject) {
  const items = [...focused(subject)];
  const results = new Map<Digest, E.ObligationAssessment>();
  const hazardEntries = new Map(items.map(({ item, entry }) => [item.subject, entry]));
  const { concurrency, focusedWorkers } = job;
  const resolve = Effect.fnUntraced(function* (item: C.Obligation) {
    const plan = yield* Effect.result(commandTarget(job, { ...subject, item }));
    if (plan._tag === "Success") return plan.success;
    results.set(item.id, yield* check(item, Effect.fail(plan.failure)));
    return undefined;
  });
  const plans = yield* Effect.forEach(
    items,
    ({ item }) => focusedWorkers.withPermit(resolve(item)),
    { concurrency },
  );
  const targets: Target[] = plans.filter((target) => target !== undefined);
  const record = (result: E.ObligationAssessment) =>
    Effect.sync(() => {
      results.set(result.id, result);
    });
  yield* Effect.forEach(
    yield* ordered(job, targets),
    ({ group, wait, onStart }) => {
      const task = executeTarget(job, { ...group, hazardEntries, onStart }, record);
      return wait.pipe(
        Effect.andThen(focusedWorkers.withPermit(task)),
        Effect.tap(() => onStart),
      );
    },
    { concurrency, discard: true },
  );
  return items.map(({ item: { id, subject: name } }) => ({
    name,
    result: results.get(id) ?? unverified(id, "Missing focused test result"),
  }));
});
