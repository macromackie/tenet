import { Effect, Schema } from "effect";
import { isDeepStrictEqual } from "node:util";
import { ToolSyncError, toolsError, validate, validationError } from "./errors.ts";
import { open, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { SyncPlan, proposeSync, parseConfig, type View } from "../contracts/index.ts";
import { standards } from "./catalog.ts";
import { conflicts, readText } from "./conflicts.ts";

const SyncResult = Schema.Literals(["updated", "unchanged"]);
type SyncResult = typeof SyncResult.Type;

const encodeResult = Schema.encodeEffect(SyncResult);
export const planSync = Effect.fn("tenet.tools.planSync")(function* (
  view: View,
  options: { details?: boolean } = {},
) {
  const before = yield* readText(view, "tenet.toml");
  const packages = yield* view.graph.packages(".");
  const issues = [
    ...packages.gaps,
    ...(yield* conflicts(view, view.snapshot.glob("**/*"), packages.value)),
  ];
  const plan = yield* proposeSync({
    view,
    before,
    standards,
    issues,
    details: options.details === true,
  });
  return yield* Schema.encodeEffect(SyncPlan)(plan).pipe(
    Effect.mapError(validationError),
    Effect.map((value) => Object.freeze(value)),
  );
}, Effect.mapError(toolsError));

function io<A>(run: (signal: AbortSignal) => Promise<A>) {
  return Effect.tryPromise({
    try: run,
    catch: (cause) => new ToolSyncError({ message: String(cause), cause }),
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
    return yield* new ToolSyncError({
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

export const applySync = Effect.fn("tenet.tools.applySync")(function* (
  root: string,
  input: SyncPlan,
) {
  const plan = yield* validate(SyncPlan, input);
  const path = join(root, "tenet.toml");
  yield* verify(path, plan.before);
  if (plan.before === plan.after || plan.blocking_conflicts.length || plan.conflicts.length)
    return yield* encodeResult("unchanged").pipe(Effect.mapError(validationError));
  const config = yield* parseConfig(plan.after);
  const selected = plan.selected.map((s) => s.id);
  if (!isDeepStrictEqual(config.pack.use, selected))
    return yield* new ToolSyncError({ message: "Sync plan does not match selected packs" });
  yield* replaceConfig(path, plan);

  return yield* encodeResult("updated").pipe(Effect.mapError(validationError));
}, Effect.mapError(toolsError));
