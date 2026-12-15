import { Effect, Schema, Result } from "effect";
import { isDeepStrictEqual } from "node:util";
import { PackSyncError, packError, validate, validationError } from "./errors.ts";
import { open, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import * as C from "../contracts/index.ts";
import { standards } from "./catalog.ts";
import { conflicts, readText } from "./conflicts.ts";

const Selection = Schema.NonEmptyArray(C.Standard).check(
  Schema.makeFilter((packs) => new Set(packs.map((p) => p.id)).size === packs.length),
);
export const SyncPlan = Schema.Struct({
  before: Schema.NullOr(Schema.String),
  after: Schema.String,
  selected: Selection,
  conflicts: Schema.Array(Schema.String),
});
export type SyncPlan = typeof SyncPlan.Type;
export const SyncResult = Schema.Literals(["updated", "unchanged"]);
export type SyncResult = typeof SyncResult.Type;

const encodeResult = Schema.encodeEffect(SyncResult);
function encodePlan(plan: SyncPlan) {
  return Schema.encodeEffect(SyncPlan)(plan).pipe(Effect.mapError(validationError));
}

const select = Effect.fn("tenet.packs.select")(function* (
  paths: readonly string[],
  existing: readonly C.PackId[],
) {
  const ids = new Set<C.PackId>(["universal@1", ...existing]);
  for (const path of paths) {
    if (/(?:^|\/)(?:package|tsconfig)\.json$|\.(?:[cm]?[jt]s|[jt]sx)$/u.test(path))
      ids.add("typescript@1");
    if (/(?:^|\/)pyproject\.toml$|\.pyi?$/u.test(path)) ids.add("python@1");
    if (/(?:^|\/)Cargo\.toml$|\.rs$/u.test(path)) ids.add("rust@1");
  }
  return yield* validate(
    Selection,
    standards.filter((s) => ids.has(s.id)),
  );
});

export const selectStandards = Effect.fn("tenet.packs.selectStandards")(function* (view: C.View) {
  const paths = (yield* view.runtime.run(view.snapshot.glob, "**/*")).value;
  return yield* select(paths, view.policy.config?.pack.use ?? []);
}, Effect.mapError(packError));

const render = Effect.fnUntraced(function* (
  ids: C.PackId[],
  before: string | null,
  config: C.Config | null,
) {
  const use = ids.map((id) => JSON.stringify(id)).join(", ");

  if (before && config) {
    const expected = { ...config, pack: { use: ids } };
    if (yield* matches(before, expected)) return before;
    for (const match of before.matchAll(/\buse["']?\s*=\s*(\[(?:#[^\n]*|[^#\]])*\])/gu)) {
      const end = match.index + match[0].length;
      const start = end - (match[1]?.length ?? 0);
      const candidate = before.slice(0, start) + "[" + use + "]" + before.slice(end);
      if (yield* matches(candidate, expected)) return candidate;
    }
  }
  return canonical(use, config?.hazard ?? []);
});

function canonical(use: string, hazards: readonly C.Hazard[]) {
  const lines = [
    "version = 1",
    "",
    "[pack]",
    "use = [" + use + "]",
    "",
    "[policy]",
    'profile = "strict"',
  ];
  for (const { tests, ...hazard } of hazards) {
    lines.push("", "[[hazard]]");
    for (const [key, value] of Object.entries(hazard))
      lines.push(key + " = " + JSON.stringify(value));
    if (tests) {
      lines.push("[hazard.tests]");
      lines.push("containment = " + JSON.stringify(tests.containment));
      lines.push("failure = " + JSON.stringify(tests.failure));
    }
  }
  return lines.join("\n") + "\n";
}

function matches(text: string, expected: C.Config) {
  return C.parseConfig(text).pipe(
    Effect.match({
      onFailure: () => false,
      onSuccess: (config) => isDeepStrictEqual(config, expected),
    }),
  );
}

export const planSync = Effect.fn("tenet.packs.planSync")(function* (view: C.View) {
  const before = yield* readText(view, "tenet.toml");
  const paths = (yield* view.runtime.run(view.snapshot.glob, "**/*")).value;
  const packages = (yield* view.runtime.run(view.graph.packages, ".")).value;
  const issues = [...packages.gaps, ...(yield* conflicts(view, paths, packages.value))];
  let config: C.Config | null = null;
  if (before !== null) {
    const parsed = yield* Effect.result(C.parseConfig(before));
    if (Result.isFailure(parsed)) {
      const selected = yield* select(paths, view.policy.config?.pack.use ?? []);
      return yield* encodePlan({
        before,
        after: before,
        selected,
        conflicts: [...issues, parsed.failure.message],
      });
    }
    config = parsed.success;
  }
  const selected = yield* select(paths, config?.pack.use ?? []);
  const ids = selected.map((s) => s.id);
  const after = yield* render(ids, before, config);
  return yield* encodePlan({ before, after, selected, conflicts: issues });
}, Effect.mapError(packError));

function io<A>(run: (signal: AbortSignal) => Promise<A>) {
  return Effect.tryPromise({
    try: run,
    catch: (cause) => new PackSyncError({ message: String(cause), cause }),
  });
}

const verify = Effect.fnUntraced(function* (path: string, before: string | null) {
  const current = yield* io((signal) => readFile(path, { encoding: "utf8", signal })).pipe(
    Effect.catch((error) => {
      const { cause } = error;
      if (cause instanceof Error && "code" in cause && cause.code === "ENOENT")
        return Effect.succeed(null);
      return Effect.fail(error);
    }),
  );
  if (current !== before)
    return yield* new PackSyncError({
      message: "Concurrent modification of tenet.toml since sync planning",
    });
});

const replaceConfig = Effect.fnUntraced(function* (path: string, plan: SyncPlan) {
  const temp = path + "." + crypto.randomUUID() + ".tmp";
  const temporary = Effect.acquireRelease(
    io(() => open(temp, "wx")),
    () => io(() => rm(temp, { force: true })).pipe(Effect.orDie),
  );
  yield* Effect.acquireUseRelease(
    temporary,
    (file) => io((signal) => file.writeFile(plan.after, { signal })),
    (file) => io(() => file.close()),
  );
  yield* verify(path, plan.before);
  yield* Effect.uninterruptible(io(() => rename(temp, path)));
}, Effect.scoped);

export const applySync = Effect.fn("tenet.packs.applySync")(function* (
  root: string,
  input: SyncPlan,
) {
  const plan = yield* validate(SyncPlan, input);
  const path = join(root, "tenet.toml");
  yield* verify(path, plan.before);
  if (plan.before === plan.after)
    return yield* encodeResult("unchanged").pipe(Effect.mapError(validationError));
  const config = yield* C.parseConfig(plan.after);
  if (
    !isDeepStrictEqual(
      config.pack.use,
      plan.selected.map((s) => s.id),
    )
  )
    return yield* new PackSyncError({ message: "Sync plan does not match selected packs" });
  yield* replaceConfig(path, plan);
  return yield* encodeResult("updated").pipe(Effect.mapError(validationError));
});
