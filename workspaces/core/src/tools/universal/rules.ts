import type { Rules, Inspection } from "../inspection.ts";
import { folderDag, publicEntries } from "./folders.ts";
import { zeroJunk } from "./zero-junk.ts";
import { hazardDiscovery } from "./hazard-discovery.ts";
import { verifiableEnforcement } from "./enforcement.ts";
import { topology } from "./topology.ts";
import { hazards } from "./hazards.ts";
import { authority } from "./authority.ts";
import { orphans } from "./orphans.ts";
import { examples, canonicalExampleCoverage } from "./examples.ts";
import type { LocalMetrics } from "../../graph/index.ts";
import { Effect } from "effect";
import { fileSize, functionSize } from "./ceiling.ts";

const components = Effect.fn("tenet.tools.components")(function* (check: Inspection) {
  const { graph } = check.ctx;
  const groups = check.resolved(yield* graph.runtimeComponents("."), true);
  const group = groups.find(
    (paths) => paths[0] === check.path && JSON.stringify(paths) === check.item.id,
  );
  if (!group) {
    check.gaps.add("Missing component for " + check.path);
    return;
  }
  cycle(check, check.path, group);
});

function cycle(check: Inspection, path: string, group: readonly string[]) {
  check.fail(
    path,
    "Runtime import cycle involving " + group.join(", "),
    "The files depend on each other.",
  );
}

const fileCeiling = Effect.fn("tenet.tools.fileCeiling")(function* (check: Inspection) {
  const { path } = check;

  const text = yield* check.text(path);
  if (text === null) return void check.gaps.add("Unreadable source " + path);
  const lines = text.split(/\r\n?|\n/u);
  fileSize(check, path, Math.max(1, lines.length - Number(lines.at(-1) === "")));
});

function measurements(file: LocalMetrics) {
  const byLocation = new Map<string, LocalMetrics["complexity"][number]>();
  for (const score of file.complexity) {
    const key = score.line + ":" + score.name;
    if (!byLocation.has(key)) byLocation.set(key, score);
  }
  return new Map(
    file.symbols.map((symbol) => {
      const score = byLocation.get(symbol.line + ":" + symbol.name);
      return [symbol.id, { symbol, score }];
    }),
  );
}

const indexes = new WeakMap<LocalMetrics, ReturnType<typeof measurements>>();

const functionCeiling = Effect.fn("tenet.tools.functionCeiling")(function* (check: Inspection) {
  const {
    path,
    ctx: { graph },
  } = check;

  const result = yield* graph.metrics(path);
  const file = check.resolved(result);
  if (!file || result.gaps.length) return;
  const row = indexes.getOrInsertComputed(file, measurements).get(check.item.id);
  if (!row) return void check.gaps.add("Missing symbol " + check.item.id);
  functionSize(check, row.symbol, row.score);
});

export const universal1 = {
  "module-dag": [
    "repository",
    "Import only declared dependencies through their public entries and keep modules acyclic.",
    topology,
  ],
  "acyclic-components": [
    "component",
    "Break runtime import cycles, including self-imports.",
    components,
  ],
  "file-ceiling": [
    "file",
    "Keep production sources at or below 300 lines.",
    { inspect: fileCeiling, mode: "ceiling", local: true },
  ],
  "function-ceiling": [
    "symbol",
    "Keep functions and methods at or below 50 lines.",
    { inspect: functionCeiling, mode: "ceiling", local: true },
  ],
  "hazard-containment": [
    "repository",
    "Declare each marked hazard and isolate it behind one safe entry.",
    hazards,
  ],
  "canonical-examples": ["contract", "Validate each nominated canonical example.", examples],
  "no-orphan-helpers": ["repository", "Place helpers and types with their owning module.", orphans],
  "policy-authority": [
    "repository",
    "Restore the base guarantee or record a decision from the base owner and migrate all projections and checks.",
    { inspect: authority, mode: "authority" },
  ],
} satisfies Rules;

export const universal2 = {
  "folder-dag": ["repository", "Break runtime cycles between sibling folders.", folderDag],
  "public-entries": [
    "repository",
    "Import through the target folder's public entry.",
    publicEntries,
  ],
  "zero-junk": [
    "repository",
    "Keep production files reachable, runtime dependencies used and exports consumed.",
    zeroJunk,
  ],
  "hazard-discovery": [
    "repository",
    "Quarantine raw SQL, child processes and eval in declared hazard owners.",
    hazardDiscovery,
  ],
  "verifiable-enforcement": [
    "contract",
    "Back each enforcement claim with a verifiable checker.",
    verifiableEnforcement,
  ],
  "canonical-example-coverage": [
    "contract",
    "Nominate a canonical example for each nontrivial production scope.",
    canonicalExampleCoverage,
  ],
} satisfies Rules;
