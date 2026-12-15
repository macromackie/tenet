import { Effect, Schema } from "effect";
import type * as C from "../contracts/index.ts";
import type * as E from "../evidence/index.ts";
import * as K from "../kernel/index.ts";
import { Identity, Result, type Prepared } from "../sandbox/index.ts";
import { assess, observation, unverified } from "./assess.ts";
import { declared } from "./declared.ts";
import { checkError, decode, invalid } from "./errors.ts";
import type { Job } from "./index.ts";
import { mount, prepare } from "./manifest.ts";
import { query, type Member, type Target } from "./targets.ts";
import { check } from "./tracing.ts";

type Decoded = { output: K.Digest; rows: readonly C.Observation[] };
const envelope = K.decodeSchema(
  Schema.Struct({ output: K.Digest, rows: Schema.Array(Schema.Unknown) }),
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
  const { output, rows } = yield* envelope(raw);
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
  return { output, rows: ordered };
});

function proofTrace(
  { item, plan }: Member,
  command: K.Trace<Decoded>,
  value: C.Observation,
): K.Trace<C.Observation> {
  const input = {
    id: item.id,
    requirement: item.requirement,
    plan: plan.root,
    command: command.root,
  };
  const key = { name: "mechanical.observation", version: 1, input };
  const deps = new Map<K.Digest, K.Dependency>();
  for (const dep of [plan.root, ...plan.deps, command.root, ...command.deps]) {
    deps.set(K.queryId(dep.key), dep);
  }
  return {
    value,
    root: { key, hash: K.fingerprint(value) },
    deps: [...deps.values()],
    reused: command.reused,
  };
}

const run = Effect.fnUntraced(function* (
  job: Job,
  target: Target,
  prepared: Prepared,
  items: C.Obligation[],
  read: K.Reader,
) {
  yield* mount(read, target);
  if (target.onStart) yield* target.onStart;
  const out = yield* decode(Result, yield* prepared.run());
  if (out.truncated) return yield* invalid("Truncated command output");
  const { code, stdout, stderr } = out;
  const output = { code, stdout, stderr };
  const rows =
    target.tool === "declared"
      ? yield* declared(output, items, target.hazardEntries)
      : yield* job.analyzers.decode(target.tool, output, items).pipe(Effect.mapError(checkError));
  return { output: K.fingerprint(output), rows };
});

const command = Effect.fn("tenet.mechanical.command")(function* (job: Job, target: Target) {
  const { view, tool, invocation, members } = target;
  const items = members.map(({ item }) => item);
  yield* Effect.annotateCurrentSpan({ tool, obligations: items.length });
  const prepared = yield* prepare(job, target);
  const input = {
    tool,
    identity: yield* decode(Identity, prepared.identity),
    invocation,
    group: K.fingerprint(items),
    limits: job.limits,
  };
  const trace = yield* query(view, "command", input, {
    kind: "derived",
    evaluate: (read) => run(job, target, prepared, items, read),
    output: (raw) => validate(raw, items, view.snapshot.id),
    reusable: (value) => value.rows.every((row) => row.gap === null),
  });
  yield* Effect.annotateCurrentSpan({ reused: trace.reused, status: "finished" });
  return trace;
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
      if (result._tag === "Failure") return unverified(item.id, result.failure.message);
      const value = result.success.value.rows[index];
      if (!value) return unverified(item.id, "Missing observation");
      return assess(item, proofTrace(member, result.success, value));
    });
    yield* publish(yield* check(item, assessment));
  }
});
