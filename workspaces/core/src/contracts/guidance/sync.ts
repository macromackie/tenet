import { Effect, Schema } from "effect";
import { isDeepStrictEqual } from "node:util";
import { posix } from "node:path";
import { Config, parseConfig, inspectConfig, type PackId } from "../policy/tenet-config.ts";
import { Standard, type Policy } from "../policy/policy-schema.ts";
import type { View } from "../policy/project-view.ts";
import { health as inspectHealth, Health } from "./health.ts";
import { Pressure } from "./policy-pressure.ts";
import { AdoptionPreview, adoptionPreview } from "../policy/ceiling-adoption.ts";
import { ScopePreview, scopeDelta } from "./scope-delta.ts";
import { Migration, inspectLegacy, type LegacyInventory } from "../policy/legacy-policy.ts";
import type { LanguageCoverage } from "./language-coverage.ts";
import { decode } from "../policy/policy-values.ts";
import { contractsError } from "../policy/errors.ts";

const Selection = Schema.NonEmptyArray(Standard).check(
  Schema.makeFilter((packs) => new Set(packs.map((p) => p.id)).size === packs.length),
);
export const SyncPlan = Schema.Struct({
  before: Schema.NullOr(Schema.String),
  after: Schema.String,
  selected: Selection,
  filenameRoles: Config.fields.policy.fields.filenameRoles,
  conflicts: Schema.Array(Schema.String),
  unsupported: Schema.optionalKey(Schema.Array(Schema.String)),
  legacy: Schema.optionalKey(Migration),
  health: Schema.Struct({ ...Health.fields, pressure: Pressure }),
  scopePreview: ScopePreview,
  adoption: Schema.optionalKey(AdoptionPreview),
  active_ratchet: Schema.optionalKey(AdoptionPreview),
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
const select = Effect.fn("tenet.contracts.select")(function* ({
  detected,
  policy,
  standards,
}: {
  detected: readonly LanguageCoverage[];
  policy: Policy;
  standards: readonly Standard[];
}) {
  const existing = policy.config?.pack.use ?? [];
  const catalog = new Map([...standards, ...policy.packs].map((pack) => [pack.id, pack]));
  const ids = new Set<PackId>(existing);
  const active = new Set(policy.packs.map((pack) => pack.id));
  if (!active.has("universal@1")) ids.add("universal@1");
  const hasRoots = detected.some(({ roots }) => roots.length);
  for (const { language, roots } of detected) {
    if (!roots.length && (hasRoots || existing.length)) continue;
    const pack = standards.find((s) => s.id === language + "@1");
    if (pack && !active.has(pack.id)) ids.add(pack.id);
  }
  return yield* decode(
    Selection,
    [...ids].map((id) => catalog.get(id)),
  );
});

const render = Effect.fnUntraced(function* ({
  ids,
  before,
  config,
}: {
  ids: PackId[];
  before: string | null;
  config: Config | null;
}) {
  const use = ids.map((id) => JSON.stringify(id)).join(", ");

  if (before && config) {
    const expected = { ...config, pack: { use: ids } };
    if (yield* matches({ text: before, expected })) return before;
    for (const match of before.matchAll(/\buse["']?\s*=\s*(\[(?:#[^\n]*|[^#\]])*\])/gu)) {
      const end = match.index + match[0].length;
      const start = end - (match[1]?.length ?? 0);
      const candidate = before.slice(0, start) + "[" + use + "]" + before.slice(end);
      if (yield* matches({ text: candidate, expected })) return candidate;
    }
  }
  return canonical({ use, config });
});

function canonical({ use, config }: { use: string; config: Config | null }) {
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

function matches({ text, expected }: { text: string; expected: Config }) {
  return parseConfig(text).pipe(
    Effect.match({
      onFailure: () => false,
      onSuccess: (config) => isDeepStrictEqual(config, expected),
    }),
  );
}

function languageCounts(languages: readonly LanguageCoverage[]) {
  const roots = new Set<string>();
  let standalone_files = 0;
  let unsupported_roots = 0;
  for (const { status, roots: manifests, standalone } of languages) {
    if (status === "unsupported") unsupported_roots += manifests.length;
    standalone_files += standalone.length;
    for (const file of standalone) roots.add(posix.dirname(file));
  }
  if (!unsupported_roots && !standalone_files) return {};
  return { language_counts: { unsupported_roots, standalone_roots: roots.size, standalone_files } };
}

function filenames(config: Config | null) {
  const filenameRoles = config?.policy.filenameRoles;
  return filenameRoles ? { filenameRoles } : {};
}

function preview(adoption: AdoptionPreview) {
  if (adoption.active) return { active_ratchet: adoption };
  return adoption.count || adoption.gaps.length ? { adoption } : {};
}

function provenance(inventory: LegacyInventory) {
  const { contracts, issues, locks } = inventory;
  if (!contracts.length && !issues.length) return locks.length ? { asset_locks: locks } : {};
  const count = contracts.length;
  const legacy: Migration = {
    ...inventory,
    count,
    packCovered: 0,
    obsolete: 0,
    localProduct: count,
  };
  return { legacy };
}

export const proposeSync = Effect.fn("tenet.contracts.proposeSync")(function* ({
  view,
  before,
  standards,
  issues,
  details,
}: {
  view: View;
  before: string | null;
  standards: readonly Standard[];
  issues: string[];
  details: boolean;
}) {
  const inspection = yield* inspectConfig(before);
  const config = inspection.kind === "current" ? inspection.config : null;
  const health = yield* inspectHealth(view);
  const inventory = yield* inspectLegacy(view);
  if (inspection.kind === "legacy")
    issues.push(
      "Review legacy tenet.toml settings before adoption: " + inspection.sections.join(", "),
    );
  const selected = yield* select({ detected: health.languages, policy: view.policy, standards });
  const after = yield* render({ ids: selected.map((s) => s.id), before, config });
  const unsupported = health.languages
    .filter((l) => l.status === "unsupported")
    .map((l) => l.language);
  const full = details || before !== after || issues.length > 0;
  const adoption = yield* adoptionPreview(view, full);
  return {
    ...preview(adoption),
    ...(full ? {} : languageCounts(health.languages)),
    ...provenance(inventory),
    before,
    after,
    selected,
    ...filenames(config),
    health,
    scopePreview: yield* scopeDelta(view.base ?? null, view),
    conflicts: issues,
    blocking_conflicts: issues,
    changed: before !== after,
    written: false,
    ...(unsupported.length ? { unsupported } : {}),
  } satisfies SyncPlan;
}, Effect.mapError(contractsError));
