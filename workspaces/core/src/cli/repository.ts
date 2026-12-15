import { Effect, Schema } from "effect";
import { inventory, Health, Migration, type View } from "../contracts/index.ts";
import type { RunSummary } from "../evidence/index.ts";
import { standards } from "../packs/index.ts";
import { migration, type Summary } from "../guide/index.ts";

const Cache = Schema.Struct({
  identity: Schema.String,
  contracts: Schema.Natural,
  packs: Schema.Array(Schema.NonEmptyString),
  health: Health,
  legacy: Schema.optionalKey(Migration),
});
type Cache = typeof Cache.Type;

export const identity = Effect.fnUntraced(
  function* (root: string) {
    const { head, tracked, paths, changed } = yield* inventory(root);
    if (!head || !changed || changed.length) return null;
    return Bun.SHA256.hash(
      JSON.stringify([head, tracked, paths, standards.map((p) => p.digest)]),
      "hex",
    );
  },
  Effect.orElseSucceed(() => null),
);

export const projection = Effect.fnUntraced(function* (
  view: View,
  health: Health,
  before: string | null,
) {
  if (!before || !view.root || before !== (yield* identity(view.root))) return;
  const { contracts, config } = view.policy;
  const legacy = yield* migration(view);
  return {
    identity: before,
    ...(legacy ? { legacy } : {}),
    contracts: contracts.length,
    packs: [...(config?.pack.use ?? [])].sort(),
    health,
  };
});

export const cached = Effect.fnUntraced(function* (root: string, raw: unknown) {
  const cache = Schema.decodeUnknownOption(Cache, { onExcessProperty: "error" })(raw);
  if (cache._tag === "None" || cache.value.identity !== (yield* identity(root))) return;
  return cache.value;
});

function quote(path: string) {
  if (/^[\w.@/-]+$/u.test(path)) return path;
  return "'" + path.replaceAll("'", "'\\''") + "'";
}

function rerun(run: RunSummary) {
  const { scope, mode } = run;
  const args = ["tenet", "check"];
  if (mode === "mechanical") args.push("--mechanical");
  if (scope === "all") args.push("--all");
  else if (typeof scope !== "string") args.push(...scope.map(quote));
  if (run.comparison) args.push("--head-only");
  if (run.base) args.push("--base", quote(run.base));
  if (run.overlay) args.push("--overlay", run.overlay_file ? quote("@" + run.overlay_file) : "-");
  if (run.clauses) args.push("--clause", quote(run.clauses.join(",")));
  return args.join(" ") + ".";
}

type Current = Pick<Cache, "contracts" | "packs" | "health"> & Pick<Summary, "legacy">;

function next(current: Current, last: RunSummary | null, changed: boolean) {
  if (current.legacy || current.health.legacy_config)
    return "Review the Tenet 0.x migration with tenet sync --dry-run.";
  if (!current.packs.length) return "Preview available standards with tenet sync --dry-run.";
  if (!last) return "Run tenet check --mechanical.";
  if (changed) return "The snapshot has changed. Run " + rerun(last);
  if (last.coverage.violated) return "Inspect findings with tenet status --run " + last.run + ".";
  if (!last.complete) return "Resolve unverified obligations and rerun " + rerun(last);
  return "All requested checks passed.";
}

function lastRun(last: RunSummary) {
  return {
    run: last.run,
    snapshot: last.snapshot,
    ...(last.base ? { base: last.base } : {}),
    ...(last.clauses ? { clauses: last.clauses } : {}),
    complete: last.complete,
    requested: last.coverage.requested,
    violated: last.coverage.violated,
    unverified: last.coverage.unverified,
  };
}

function virtualRun(overlay: RunSummary) {
  const source = overlay.overlay_file ? "the original file" : "the original JSON on stdin";
  const replay = "Replay with tenet status --run " + overlay.run + ".";
  const next_action = replay + " To recheck with " + source + ", run " + rerun(overlay);
  return { ...lastRun(overlay), overlay: true, next_action } as const;
}

export function summary(
  current: Current,
  last: RunSummary | null,
  snapshot: string,
  overlay: RunSummary | null,
) {
  const { contracts, packs, health, legacy } = current;
  const changed = last?.snapshot !== snapshot;
  const freshness = !last ? "unknown" : changed ? "changed" : "current";
  const last_run = last && lastRun(last);
  const last_overlay_run = overlay && virtualRun(overlay);
  return {
    contracts,
    packs,
    health,
    ...(legacy ? { legacy } : {}),
    last_run,
    freshness,
    ...(last_overlay_run ? { last_overlay_run } : {}),
    next_action:
      !last && last_overlay_run ? last_overlay_run.next_action : next(current, last, changed),
  } as const;
}
