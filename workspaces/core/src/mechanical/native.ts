import { Effect, Schema } from "effect";
import type * as C from "../contracts/index.ts";
import type * as E from "../evidence/index.ts";
import * as K from "../kernel/index.ts";
import { Identity, Result, type Prepared } from "../sandbox/index.ts";
import { assess, observation, unverified } from "./assess.ts";
import { declared } from "./declared.ts";
import { checkError, decode, invalid } from "./errors.ts";
import type { Job } from "./index.ts";
import { prepare } from "./manifest.ts";
import { query, type Member, type Target } from "./targets.ts";
import { withDetails } from "./summary.ts";
import { check } from "./tracing.ts";
import { gap, launchFailure } from "./issues.ts";

type Decoded = { code: number; output: K.Digest; rows: readonly C.Observation[] };
const envelope = K.decodeSchema(
  Schema.Struct({ code: Schema.Int, output: K.Digest, rows: Schema.Array(Schema.Unknown) }),
);
const identified = Schema.is(Schema.Struct({ id: K.Digest }));

function missing(id: K.Digest, gap: string): C.Observation {
  return { id, failures: [], support: null, gap };
}

const validate = Effect.fnUntraced(function* (
  raw: unknown,
  items: readonly C.Obligation[],
  snapshot: K.Digest,
) {
  const { code, output, rows } = yield* envelope(raw);
  const expected = new Map(items.map((item) => [item.id, item]));
  const observations = new Map<K.Digest, C.Observation>();
  let unmatched = false;
  for (const row of rows) {
    const item = identified(row) ? expected.get(row.id) : undefined;
    if (!item) {
      unmatched = true;
      continue;
    }
    const { id } = item;
    if (observations.has(id)) {
      observations.set(id, missing(id, "Duplicate observations for obligation"));
      continue;
    }
    const value = yield* observation(row, item, snapshot).pipe(
      Effect.catch((error) => Effect.succeed(missing(id, error.message))),
    );
    observations.set(id, value);
  }
  const ordered = items.map(({ id }) => {
    const value = observations.get(id);
    if (!value) return missing(id, "No matching observation");
    if (unmatched && !value.gap) return { ...value, gap: "Unexpected observation identity" };
    return value;
  });
  return { code, output, rows: ordered };
});

function proofTrace(
  { item, plan }: Member,
  command: K.Trace<Decoded>,
  value: C.Observation,
  inputs: readonly K.Dependency[],
): K.Trace<C.Observation> {
  const input = {
    id: item.id,
    requirement: item.requirement,
    plan: plan.root,
    command: command.root,
  };
  const key = { name: "mechanical.observation", version: 2, input };
  const deps = new Map<K.Digest, K.Dependency>();
  for (const dep of [plan.root, ...plan.deps, command.root, ...command.deps]) {
    deps.set(K.dependencyId(dep), dep);
  }
  return {
    value,
    root: { key, hash: K.fingerprint(value) },
    deps: [...deps.values(), ...inputs.filter((dep) => !deps.has(K.dependencyId(dep)))],
    reused: command.reused,
  };
}

const run = Effect.fnUntraced(function* (
  job: Job,
  target: Target,
  prepared: Prepared,
  items: C.Obligation[],
) {
  if (target.onStart) yield* target.onStart;
  const out = yield* decode(Result, yield* prepared.run());
  const failed = launchFailure(out);
  if (failed) return yield* failed;
  if (out.truncated) return yield* invalid("Truncated command output");
  const { code, stdout, stderr } = out;
  const output = { code, stdout, stderr };
  const rows =
    target.tool === "declared"
      ? yield* declared(output, items, target.hazardEntries)
      : yield* job.analyzers.decode(target.tool, output, items).pipe(Effect.mapError(checkError));
  return { code, output: K.fingerprint(output), rows };
});

const command = Effect.fn("tenet.mechanical.command")(function* (job: Job, target: Target) {
  const { view, tool, invocation, members } = target;
  const items = members.map(({ item }) => item);
  yield* Effect.annotateCurrentSpan({
    tool,
    targets: items.map((item) => item.target),
    obligations: items.length,
  });
  const { prepared, digest, inputs } = yield* prepare(job, target);
  const input = {
    tool,
    identity: yield* decode(Identity, prepared.identity),
    invocation,
    group: K.fingerprint({ items, digest }),
    limits: job.limits,
  };
  // Preparation revalidates every file before lookup. The manifest hash binds
  // their contents to the command, and each proof retains the individual reads.
  const trace = yield* query(view, "command", input, {
    kind: "derived",
    evaluate: () => run(job, target, prepared, items),
    output: (raw) => validate(raw, items, view.snapshot.id),
    reusable: (value) => value.rows.every((row) => row.gap === null),
  });
  yield* Effect.annotateCurrentSpan({
    ...prepared.details,
    exit_code: trace.value.code,
    reused: trace.reused,
    status: "finished",
  });
  return { trace, inputs, details: prepared.details };
});

type Publish = (result: E.ObligationAssessment) => Effect.Effect<void>;

export const executeTarget = Effect.fnUntraced(function* (
  job: Job,
  target: Target,
  publish: Publish,
) {
  const result = yield* Effect.result(command(job, target));
  for (const [index, member] of target.members.entries()) {
    const { item } = member;
    const assessment = Effect.sync(() => {
      if (result._tag === "Failure") return gap(item, target.tool, result.failure);
      const { trace, inputs, details } = result.success;
      const value = trace.value.rows[index];
      if (!value) return unverified(item.id, "Missing observation");
      const row = withDetails(value, item, details, target.invocation.cwd, trace.value.code);
      return assess(item, proofTrace(member, trace, row, inputs));
    });
    yield* publish(yield* check(item, assessment));
  }
});
