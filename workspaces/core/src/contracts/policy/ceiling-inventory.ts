import { Effect, Schema } from "effect";
import { Digest, fingerprint } from "../../snapshot/index.ts";
import { sizeSubjects, type Sizes, type SizeSubject } from "./ratchet.ts";
import type { MeasurementView } from "./project-view.ts";
import type { Policy } from "./policy-schema.ts";
import { roleAssignment, readGeneratedPatterns, type FileRole } from "../../graph/index.ts";
import { explicitRoles } from "./tenet-config.ts";
import { source } from "./source-kinds.ts";

const patterns = new WeakMap<MeasurementView, readonly string[]>();
const generatedPatterns = Effect.fnUntraced(function* (view: MeasurementView) {
  const generated = patterns.get(view) ?? [
    "**/generated/**",
    "**/__generated__/**",
    ...(yield* readGeneratedPatterns(view.snapshot)),
  ];
  patterns.set(view, generated);
  return generated;
});

const fileText = Effect.fnUntraced(function* ({ snapshot, graph }: MeasurementView, path: string) {
  const value = snapshot.file(path);
  if (!value || value.mode === "symlink") return null;
  return {
    entry: value,
    text: graph.residentText(path) ?? new TextDecoder().decode(yield* snapshot.bytes(value.hash)),
  };
});

const productionSource = Effect.fnUntraced(function* (
  view: MeasurementView,
  path: string,
  override: FileRole | undefined,
  generated: readonly string[],
) {
  if (roleAssignment(path, "", generated, override).role !== "production") return;
  const file = yield* fileText(view, path);
  if (!file) return;
  const assignment = roleAssignment(path, file.text, generated, override);
  if (assignment.role !== "production") return;
  if (!override && path.endsWith(".rs")) {
    const { value } = yield* view.graph.role(path);
    if (value.source === "attribute" && value.role === "test") return;
  }
  return { ...file, reason: assignment.reason };
});

export const production = Effect.fnUntraced(function* (
  view: MeasurementView,
  policy: Policy,
  paths: readonly string[],
  overrides = policy.config?.roles,
) {
  const roles = explicitRoles(overrides);
  const hazards = new Set(policy.config?.hazard.map((h) => h.path));
  const generated = yield* generatedPatterns(view);
  const files = new Map<string, NonNullable<Effect.Success<ReturnType<typeof productionSource>>>>();
  for (const path of paths) {
    if (!source.test(path) || hazards.has(path)) continue;
    const [override] = roles(path);
    const input = yield* productionSource(view, path, override, generated);
    if (input) files.set(path, input);
  }
  return files;
});

const Callable = Schema.Tuple([
  Schema.String,
  Schema.Natural,
  Schema.String,
  Schema.NullOr(Digest),
]);
const FileSize = Schema.Tuple([Schema.String, Schema.Natural, Digest, Schema.Array(Callable)]);
const Measurement = Schema.Union([FileSize, Schema.Literals(["gap", "excluded"])]);
type Measurement = typeof Measurement.Type;
const Bucket = Schema.Array(Schema.Tuple([Schema.String, Measurement]));
type Bucket = typeof Bucket.Type;
type Request = { path: string; key: string };
type Input = { view: MeasurementView; policy: Policy };

function compact(rows: SizeSubject[]): Measurement {
  const [file, ...functions] = rows;
  if (!file?.signature) return "gap";
  return [
    file.reason,
    file.lines,
    file.signature,
    functions.map((row) => [
      row.subject.slice(file.path.length),
      row.lines,
      row.key,
      row.signature,
    ]),
  ];
}

function expand(path: string, [reason, lines, signature, functions]: typeof FileSize.Type) {
  const rows: SizeSubject[] = [
    { path, subject: path, nominal: 300, lines, key: "file", signature, reason },
  ];
  for (const [suffix, count, key, body] of functions) {
    rows.push({
      path,
      subject: path + suffix,
      nominal: 50,
      lines: count,
      key,
      signature: body,
      reason,
    });
  }
  return rows;
}

const refresh = Effect.fnUntraced(function* (
  { view, policy }: Input,
  requests: Request[],
  prior: Bucket = [],
): Effect.fn.Return<Bucket, Effect.Error<ReturnType<typeof production>>> {
  const known = new Map(prior);
  const missing = requests.filter((r) => !known.has(r.key));
  if (!missing.length) return prior;
  const files = yield* production(
    view,
    policy,
    missing.map((r) => r.path),
  );
  const additions: [string, Measurement][] = [];
  for (const { path, key } of missing) {
    const file = files.get(path);
    if (!file) {
      additions.push([key, "excluded"]);
      continue;
    }
    const facts = yield* view.graph.sizeFacts(path);
    if (!facts.value || facts.issues.some((issue) => issue.kind === "parse")) {
      additions.push([key, "gap"]);
      continue;
    }
    additions.push([key, compact(sizeSubjects(path, file.text, facts.value, file.reason))]);
  }
  // Bound historical versions without evicting measurements needed by this selection.
  const active = new Set(requests.map((r) => r.key));
  return [...additions, ...prior.filter(([key], index) => index < 256 || active.has(key))];
});

function settings({ snapshot }: MeasurementView, policy: Policy, generated: readonly string[]) {
  const common = fingerprint([
    policy.config?.roles ?? {},
    policy.config?.hazard.map((h) => h.path) ?? [],
    generated,
  ]);
  const rust = fingerprint(
    snapshot.glob("**/{*.rs,Cargo.toml,tenet.toml}").map((p) => [p, snapshot.file(p)]),
  );
  return { common, rust };
}

const buckets = new WeakMap<object, Map<string, Bucket>>();
const inventories = new WeakMap<object, Map<string, Measurement>>();
export const inventory = Effect.fnUntraced(function* (
  view: MeasurementView,
  policy: Policy,
  paths: readonly string[],
) {
  const { groups, common, queries, loaded } = requestsFor(
    view,
    paths,
    settings(view, policy, yield* generatedPatterns(view)),
  );
  const { reconcile } = view.graph;
  const resident = reconcile && buckets.getOrInsertComputed(reconcile, () => new Map());
  const input = { view, policy };
  for (const [bucket, requests] of groups) {
    const update = (prior?: Bucket) => refresh(input, requests, prior);
    const rows = yield* reconcile
      ? reconcile("ceilings", String(bucket), common, Bucket, update, resident)
      : update();
    for (const [key, value] of rows) loaded.set(common + key, value);
  }
  return assemble(queries, loaded, common);
});

function requestsFor(
  view: MeasurementView,
  paths: readonly string[],
  { common, rust }: ReturnType<typeof settings>,
) {
  const queries: Request[] = [];
  const groups = new Map<number, Request[]>();
  const { reconcile } = view.graph;
  const loaded = inventories.getOrInsertComputed(reconcile ?? view.graph, () => new Map());
  for (const path of paths) {
    const entry = view.snapshot.file(path);
    if (!entry || entry.mode === "symlink" || !source.test(path)) continue;
    const key = JSON.stringify([path, entry.mode, entry.hash, path.endsWith(".rs") ? rust : null]);
    const request = { path, key };
    queries.push(request);
    if (loaded.has(common + key)) continue;
    const bucket = Number(Bun.hash(path) % 32n);
    groups.getOrInsertComputed(bucket, () => []).push(request);
  }
  return { groups, common, queries, loaded };
}

function assemble(queries: Request[], loaded: Map<string, Measurement>, common: string) {
  const sizes: Sizes = { files: new Map(), gaps: new Set() };
  for (const { path, key } of queries) {
    const row = loaded.get(common + key);
    if (row === "excluded") continue;
    if (!row || row === "gap") sizes.gaps.add(path);
    else sizes.files.set(path, expand(path, row));
  }
  return sizes;
}
