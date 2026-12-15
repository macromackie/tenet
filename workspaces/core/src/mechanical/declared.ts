import { posix } from "node:path";
import { Effect, Schema } from "effect";
import { fingerprint } from "../kernel/index.ts";
import type * as C from "../contracts/index.ts";
import { Defect } from "../evidence/index.ts";
import { decode, invalid } from "./errors.ts";

export const declaredPlan = Effect.fnUntraced(function* (
  ctx: C.Analysis,
  item: C.Obligation,
  argv: C.Argv,
) {
  const owner = ctx.policy.contracts.find((contract) =>
    contract.clauses.some((clause) => clause.id === item.clause),
  );
  const cwd = owner?.root ?? "";
  const paths = yield* ctx.read.get(ctx.snapshot.glob, "**/*");
  const files = paths.filter((path) => !cwd || path.startsWith(cwd + "/"));
  return { argv, cwd, files };
});

const tests = Schema.optionalKey(Schema.Array(Schema.String));
const attestation = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ ok: Schema.Literal(true), tests }),
    Schema.Struct({ ok: Schema.Literal(false), defects: Schema.NonEmptyArray(Defect), tests }),
  ]),
);

export const declared = Effect.fnUntraced(function* (
  out: C.Output,
  items: readonly C.Obligation[],
  entries?: ReadonlyMap<string, string>,
) {
  const raw = yield* decode(attestation, out.stdout);
  if (raw.ok && out.code !== 0)
    return yield* invalid("Declared check reported success with a nonzero exit code");
  const focused = items.every((item) => item.scope === "hazard-test");
  if (!focused && raw.tests) return yield* invalid("Unexpected focused test identities");
  // A shared command must attest each role by its full hazard-id/role name.
  const covered = new Set(raw.tests ?? (items.length === 1 ? [items[0]?.subject] : []));
  const failures = raw.ok ? [] : raw.defects;
  return items.map(({ id, subject, target }) => {
    const attested = !focused || covered.has(subject);
    const matches = attested
      ? failures.filter((d) => d.path === target || d.path === entries?.get(subject))
      : [];
    const support = { subject, ok: raw.ok };
    let gap = null;
    if (!attested) gap = "Missing focused test evidence for " + subject;
    else if (!raw.ok && !matches.length) gap = "Declared failure does not cover this subject";
    return { id, failures: matches, support, gap };
  });
});

const localScripts = Effect.fnUntraced(function* (plan: C.Invocation) {
  const scripts: string[] = [];
  for (const arg of plan.argv) {
    const file = arg.replace(/^--?[^=]+=/u, "");
    if (!/\.(?:[cm]?[jt]sx?|py|rs|sh|bash)$/u.test(file)) continue;
    if (posix.isAbsolute(file)) return yield* invalid("Unresolved absolute checker " + file);
    scripts.push(posix.join(plan.cwd, file));
  }
  return scripts;
});

const dependencies = Effect.fnUntraced(function* (
  view: C.View,
  path: string,
  files: Set<string>,
  tracked: boolean,
) {
  if (!/\.(?:[cm]?[jt]sx?|py|rs)$/u.test(path)) return;
  const { value } = yield* view.runtime.run(view.graph.imports, path);
  const gaps = value.gaps.filter((g) => !g.startsWith("Global script scope in "));
  if (gaps.length) return yield* invalid("Unresolved checker dependencies: " + gaps.join(", "));
  for (const edge of value.value) {
    if (edge.external) continue;
    if (!edge.to || (tracked && !files.has(edge.to)))
      return yield* invalid("Unbound checker dependency " + edge.specifier);
    files.add(edge.to);
  }
});

const scriptsFor = Effect.fnUntraced(function* (
  policy: C.Policy,
  plan: C.Invocation,
  item: C.Obligation,
) {
  const clause = policy.contracts.flatMap((c) => c.clauses).find((c) => c.id === item.clause);
  const tracked = clause?.checkFiles;
  const scripts = yield* localScripts(plan);
  const files = new Set(tracked ?? scripts);
  for (const path of scripts) {
    if (!files.has(path)) return yield* invalid("Missing policy checker " + path);
  }
  return { implementation: clause?.implementation, tracked, files, primary: scripts[0] };
});

export const checkerSource = Effect.fnUntraced(function* (
  view: C.View,
  plan: C.Invocation,
  item: C.Obligation,
) {
  const { snapshot, runtime, policy } = view;
  const { implementation, tracked, files, primary } = yield* scriptsFor(policy, plan, item);
  if (!files.size) return;
  const inputs = [];
  for (const path of files) {
    const { value: entry } = yield* runtime.run(snapshot.file, path);
    if (!entry || entry.mode === "symlink")
      return yield* invalid("Missing regular policy checker " + path);
    inputs.push({ path, entry });
    yield* dependencies(view, path, files, !!tracked);
  }
  if (tracked && implementation !== fingerprint(inputs))
    return yield* invalid("Policy checker does not match the declared binding");
  const side = item.cell.startsWith("base/") ? "base" : "head";
  const main = inputs.find((input) => input.path === primary) ?? inputs[0];
  if (!main) return yield* invalid("Missing checker provenance");
  const provenance = { side, snapshot: snapshot.id, policy: policy.digest, ...main, inputs };
  return { snapshot, provenance, entries: new Map(inputs.map(({ path, entry }) => [path, entry])) };
});
