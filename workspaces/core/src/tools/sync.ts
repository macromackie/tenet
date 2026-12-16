import { Effect, Schema } from "effect";
import { isDeepStrictEqual } from "node:util";
import { ToolSyncError, toolsError, validate, validationError } from "./errors.ts";
import { open, readFile, rename, rm } from "node:fs/promises";
import { join, posix } from "node:path";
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
  filenameRoles: C.Config.fields.policy.fields.filenameRoles,
  conflicts: Schema.Array(Schema.String),
  unsupported: Schema.optionalKey(Schema.Array(Schema.String)),
  legacy: Schema.optionalKey(C.Migration),
  health: Schema.Struct({ ...C.Health.fields, pressure: C.Pressure }),
  scopePreview: C.ScopePreview,
  adoption: Schema.optionalKey(C.AdoptionPreview),
  active_ratchet: Schema.optionalKey(C.AdoptionPreview),
  asset_locks: Schema.optionalKey(Schema.Array(Schema.String)),
  language_counts: Schema.optionalKey(
    Schema.Struct({
      unsupported_roots: Schema.Natural,
      standalone_roots: Schema.Natural,
      standalone_files: Schema.Natural,
    }),
  ),
  changed: Schema.Boolean,
  written: Schema.Boolean,
  blocking_conflicts: Schema.Array(Schema.String),
});
export type SyncPlan = typeof SyncPlan.Type;
const SyncResult = Schema.Literals(["updated", "unchanged"]);
type SyncResult = typeof SyncResult.Type;

const encodeResult = Schema.encodeEffect(SyncResult);
function encodePlan(plan: SyncPlan) {
  return Schema.encodeEffect(SyncPlan)(plan).pipe(
    Effect.mapError(validationError),
    Effect.map((value) => Object.freeze(value)),
  );
}

const select = Effect.fn("tenet.tools.select")(function* (
  detected: readonly C.LanguageCoverage[],
  policy: C.Policy,
) {
  const existing = policy.config?.pack.use ?? [];
  const catalog = new Map([...standards, ...policy.packs].map((pack) => [pack.id, pack]));
  const ids = new Set<C.PackId>(existing);
  const active = new Set(policy.packs.map((pack) => pack.id));
  if (!active.has("universal@1")) ids.add("universal@1");
  const hasRoots = detected.some(({ roots }) => roots.length);
  for (const { language, roots } of detected) {
    if (!roots.length && (hasRoots || existing.length)) continue;
    const pack = standards.find((s) => s.id === language + "@1");
    if (pack && !active.has(pack.id)) ids.add(pack.id);
  }
  return yield* validate(
    Selection,
    [...ids].map((id) => catalog.get(id)),
  );
});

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
  return canonical(use, config);
});

function canonical(use: string, config: C.Config | null) {
  const lines = [
    "version = 1",
    "",
    "[pack]",
    "use = [" + use + "]",
    "",
    "[policy]",
    'profile = "strict"',
  ];
  if (!config) return lines.join("\n") + "\n";
  if (config.policy.filenameRoles)
    lines.push("filenameRoles = " + JSON.stringify(config.policy.filenameRoles));
  if (config.roles) {
    lines.push("", "[roles]");
    for (const [role, patterns] of Object.entries(config.roles))
      lines.push(role + " = " + JSON.stringify(patterns));
  }
  for (const { tests, ...hazard } of config.hazard) {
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

function languageCounts(languages: readonly C.LanguageCoverage[]) {
  const roots = new Set<string>();
  let standalone_files = 0;
  let unsupported_roots = 0;
  for (const { status, roots: manifests, standalone } of languages) {
    if (status === "unsupported") unsupported_roots += manifests.length;
    standalone_files += standalone.length;
    for (const file of standalone) roots.add(posix.dirname(file));
  }
  return { unsupported_roots, standalone_roots: roots.size, standalone_files };
}

function compactCounts(languages: readonly C.LanguageCoverage[], details: boolean) {
  if (details) return {};
  const language_counts = languageCounts(languages);
  if (!language_counts.unsupported_roots && !language_counts.standalone_files) return {};
  return { language_counts };
}

function preview(adoption: C.AdoptionPreview) {
  if (adoption.active) return { active_ratchet: adoption };
  return adoption.count || adoption.gaps.length ? { adoption } : {};
}

function provenance(inventory: C.LegacyInventory) {
  const legacy = C.migrationSummary(inventory);
  if (legacy) return { legacy };
  return inventory.locks.length ? { asset_locks: inventory.locks } : {};
}

export const planSync = Effect.fn("tenet.tools.planSync")(function* (
  view: C.View,
  options: { details?: boolean } = {},
) {
  const before = yield* readText(view, "tenet.toml");
  const inspection = yield* C.inspectConfig(before);
  const config = inspection.kind === "current" ? inspection.config : null;
  const paths = view.snapshot.glob("**/*");
  const health = yield* C.health(view);
  const inventory = yield* C.inspectLegacy(view);
  const packages = yield* view.graph.packages(".");
  const issues = [...packages.gaps, ...(yield* conflicts(view, paths, packages.value))];
  if (inspection.kind === "legacy")
    issues.push(
      "Review legacy tenet.toml settings before adoption: " + inspection.sections.join(", "),
    );
  const selected = yield* select(health.languages, view.policy);
  const after = yield* render(
    selected.map((s) => s.id),
    before,
    config,
  );
  const unsupported = health.languages
    .filter((l) => l.status === "unsupported")
    .map((l) => l.language);
  const details = before !== after || issues.length > 0 || options.details === true;
  const adoption = yield* C.adoptionPreview(view, details);
  return yield* encodePlan({
    ...preview(adoption),
    ...compactCounts(health.languages, details),
    ...provenance(inventory),
    before,
    after,
    selected,
    ...(config?.policy.filenameRoles ? { filenameRoles: config.policy.filenameRoles } : {}),
    health,
    scopePreview: yield* C.scopeDelta(view.base ?? null, view),
    conflicts: issues,
    blocking_conflicts: issues,
    changed: before !== after,
    written: false,
    ...(unsupported.length ? { unsupported } : {}),
  });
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
  const config = yield* C.parseConfig(plan.after);
  const selected = plan.selected.map((s) => s.id);
  if (!isDeepStrictEqual(config.pack.use, selected))
    return yield* new ToolSyncError({ message: "Sync plan does not match selected packs" });
  yield* replaceConfig(path, plan);

  return yield* encodeResult("updated").pipe(Effect.mapError(validationError));
}, Effect.mapError(toolsError));
