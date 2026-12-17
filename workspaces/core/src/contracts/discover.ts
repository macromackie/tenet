import { posix } from "node:path";
import { Effect } from "effect";
import type { Graph } from "../graph/index.ts";
import { fingerprint } from "../snapshot/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { indexPolicy } from "./changes.ts";
import {
  type CeilingRatchet,
  type DecisionRecord,
  parseDecisionDocument,
  validateApproval,
} from "./decisions.ts";
import { effectivePacks, explicitRoles, inspectConfig, type PackId } from "./config.ts";
import { parseContract } from "./markdown.ts";
import { resolve } from "./projection.ts";
import { source } from "./source.ts";
import { legacyMetadata, visible } from "./legacy.ts";
import { topology } from "./topology.ts";
import { compare, decode } from "./validate.ts";
import { type Clause, type Contract, Policy, type Standard, Standards } from "./policy.ts";
import { ContractConfigError, ContractDecisionError, contractsError, invalid } from "./errors.ts";

import { governed, topologyScope } from "./scope.ts";

const checkInputs = Effect.fnUntraced(function* (
  files: Set<string>,
  paths: Set<string>,
  snapshot: Snapshot,
) {
  const checkFiles = [...files].sort();
  const inputs = [];
  for (const path of checkFiles) {
    if (!paths.has(path) || snapshot.file(path)?.mode === "symlink")
      return yield* invalid("Check imports an auxiliary input: " + path);
    inputs.push({ path, entry: snapshot.file(path) });
  }
  return { checkFiles, implementation: fingerprint(["checker/2", inputs]) };
});

const bindChecks = Effect.fn("tenet.contracts.bindChecks")(function* (
  contract: Contract,
  snapshot: Snapshot,
  graph: Graph,
) {
  if (!contract.clauses.some((clause) => clause.command)) return contract;
  const paths = new Set(snapshot.glob("**/*"));
  const generated = snapshot.manifest.members.filter((m) => m.lane === "generated");
  const clauses: Clause[] = [];
  for (const clause of contract.clauses) {
    if (!clause.command) {
      clauses.push(clause);
      continue;
    }
    const files = yield* checkerFiles(contract, clause, paths, generated);
    yield* includeImports(files, graph);
    clauses.push({ ...clause, ...(yield* checkInputs(files, paths, snapshot)) });
  }
  return { ...contract, clauses };
});

const includeImports = Effect.fn("tenet.contracts.includeImports")(function* (
  files: Set<string>,
  graph: Graph,
) {
  for (const path of files) {
    if ((yield* graph.role(path)).value.role === "generated")
      return yield* invalid("Generated checker: " + path);
    if (!/\.(?:[cm]?[jt]s|[jt]sx|py|rs)$/u.test(path)) continue;
    const imports = yield* graph.imports(path);
    if (imports.gaps.some((g) => !g.startsWith("Global script scope")))
      return yield* invalid("Incomplete checker dependencies: " + imports.gaps.join(", "));
    for (const edge of imports.value) {
      if (edge.to && !edge.external) files.add(edge.to);
    }
  }
});

export const validateExample = Effect.fn("tenet.contracts.validateExample")(function* (
  contract: Contract,
  snapshot: Snapshot,
  owner: Graph["owner"],
) {
  if (!contract.example) return;
  const path = posix.join(contract.root, contract.example);
  const entry = snapshot.file(path);
  if (!entry || entry.mode === "symlink" || !governed(contract)(path))
    return yield* invalid(`Invalid example ${path} for ${contract.id}`);
  const expected = yield* owner(contract.path);
  const actual = yield* owner(path);
  if (expected.gaps.length || actual.gaps.length || expected.value?.root !== actual.value?.root)
    return yield* invalid(`Invalid example package for ${path} in ${contract.id}`);
});

const decisions = Effect.fn("tenet.contracts.decisions")(function* (snapshot: Snapshot) {
  const paths = snapshot.glob("**/.contracts/decisions.yaml");
  const seen = new Set<string>();
  const result: DecisionRecord[] = [];
  let ceiling_ratchet: CeilingRatchet | undefined;
  for (const path of paths) {
    const text = yield* source(snapshot, path);
    const document = yield* parseDecisionDocument(path, text);
    if (document.ratchet) {
      ceiling_ratchet = document.ratchet;
      seen.add(ceiling_ratchet.id);
    }
    for (const entry of document.decisions) {
      if (seen.has(entry.id))
        return yield* new ContractDecisionError({
          path,
          message: "Duplicate decision id " + entry.id,
        });
      seen.add(entry.id);
      result.push(entry);
    }
  }
  const decisions = result.sort((a, b) => compare(a.id, b.id));
  return ceiling_ratchet ? { decisions, ceiling_ratchet } : { decisions };
});

const configuration = Effect.fnUntraced(function* (snapshot: Snapshot, allowLegacy: boolean) {
  const exists = snapshot.file("tenet.toml");
  const inspection = yield* inspectConfig(exists ? yield* source(snapshot, "tenet.toml") : null);
  if (inspection.kind === "legacy") {
    if (!allowLegacy)
      return yield* new ContractConfigError({
        path: "tenet.toml",
        message: "Legacy tenet.toml requires migration: " + inspection.sections.join(", "),
      });
    return { config: null, legacy_config: inspection.sections };
  }
  const config = inspection.kind === "current" ? inspection.config : null;
  if (config?.roles) {
    const roles = explicitRoles(config.roles);
    for (const { path } of snapshot.manifest.members) {
      if (roles(path).length > 1)
        return yield* new ContractConfigError({
          path: "tenet.toml",
          message: "Conflicting explicit roles for " + path,
        });
    }
  }
  return { config };
});

const resolveEntries = Effect.fnUntraced(function* (
  contract: Contract,
  snapshot: Snapshot,
  declarations: Map<string, string>,
) {
  if (!contract.entries) return contract;
  const resolved: Record<string, string[]> = {};
  for (const [kind, names] of Object.entries(contract.entries)) {
    const paths = names.map((name) => posix.join(contract.root, name));
    for (const path of paths) {
      const previous = declarations.get(path);
      if (previous && previous !== kind)
        return yield* invalid(`Contradictory entries for ${path} in ${contract.path}`);
      const entry = snapshot.file(path);
      const valid =
        kind === "capabilities"
          ? snapshot.list(path).length > 0
          : entry && entry.mode !== "symlink";
      if (!valid) return yield* invalid(`Invalid ${kind} entry ${path} in ${contract.path}`);
      declarations.set(path, kind);
    }
    resolved[kind] = paths;
  }
  return { ...contract, entries: resolved };
});

const topologyHash = Effect.fnUntraced(function* (snapshot: Snapshot, file: string) {
  const entry = snapshot.manifest.members.find(
    (m) => m.path === file && m.lane === "ordinary",
  )?.entry;
  if (!entry || entry.mode === "symlink")
    return yield* invalid("Missing canonical topology " + file);
  return entry.hash;
});
type Discovery = { snapshot: Snapshot; graph: Graph; mode: Mode };
const documents = Effect.fnUntraced(function* ({ snapshot, graph, mode }: Discovery) {
  const allowLegacy = mode === "preview";
  const paths = snapshot.glob("**/.contracts/**/CONTRACT.md");
  const parsed: Contract[] = [];
  const entries = new Map<string, string>();
  for (const path of paths) {
    if (allowLegacy && !visible(path)) continue;
    const text = yield* source(snapshot, path);
    if (allowLegacy && (yield* legacyMetadata(text).pipe(Effect.orElseSucceed(() => null))))
      continue;
    const contract = yield* resolveEntries(yield* parseContract(path, text), snapshot, entries);
    const bound = yield* bindChecks(contract, snapshot, graph);
    if (contract.topology) {
      const file = posix.join(contract.root, contract.topology);
      const topologyDigest = yield* topologyHash(snapshot, file);
      parsed.push({ ...bound, topologyDigest });
    } else parsed.push(bound);
  }
  const contracts = yield* resolve(parsed.sort((a, b) => compare(a.id, b.id)));
  if (mode === "browse") return contracts;
  for (const contract of contracts)
    yield* validateExample(contract, snapshot, graph.owner).pipe(
      Effect.mapError((error) => Object.assign(error, { path: contract.path })),
    );
  return contracts;
});

const adopted = Effect.fnUntraced(function* (
  use: readonly PackId[],
  standards: readonly Standard[],
) {
  const available = yield* decode(Standards, standards);
  const catalog = new Map(available.map((s) => [s.id, s]));
  const packs: Standard[] = [];
  for (const id of effectivePacks(use).sort(compare)) {
    const pack = catalog.get(id);
    if (!pack) return yield* invalid("Adopted standard unavailable: " + id);
    packs.push(pack);
  }
  return packs;
});

type Mode = "check" | "preview" | "browse";
export const discover = Effect.fn("tenet.contracts.discover")(function* (
  input: Discovery & { standards: readonly Standard[] },
) {
  const { snapshot, graph, mode, standards } = input;
  const preview = mode === "preview";
  const settings = yield* configuration(snapshot, preview);
  const contracts = yield* documents(input);
  const packs = yield* adopted(settings.config?.pack.use ?? [], standards);
  const policy = {
    ...settings,
    contracts,
    packs,
    topology: yield* topology(contracts.map(topologyScope), graph),
    ...(yield* decisions(snapshot)),
  };
  const result = yield* decode(Policy, { ...policy, digest: fingerprint(["policy/2", policy]) });
  const record = result.ceiling_ratchet;
  if (!preview && record) yield* validateApproval(yield* indexPolicy(result), record);
  return result;
}, Effect.mapError(contractsError));

const checkerFiles = Effect.fnUntraced(function* (
  contract: Contract,
  clause: Clause,
  paths: Set<string>,
  generated: readonly { path: string }[],
) {
  if (!clause.command) return yield* invalid("Unbound checker");
  const files = new Set<string>();
  for (const arg of clause.command) {
    const file = arg.replace(/^--?[^=]+=/u, "");
    if (!file) return yield* invalid("Missing checker argument");
    if (unsafeChecker(file)) return yield* invalid("Invalid checker path " + file);
    const path = posix.join(contract.root, file);
    if (generated.some((input) => input.path === path))
      return yield* invalid("A declared check cannot use an auxiliary generated input: " + path);
    if (paths.has(path)) files.add(path);
    else if (file.includes("/") || /\.(?:[cm]?[jt]s|sh|py)$/u.test(file))
      return yield* invalid("Missing checker input " + path);
  }
  if (!files.size) return yield* invalid("Missing checker for " + clause.id);
  return files;
});
function unsafeChecker(file: string) {
  return posix.isAbsolute(file) || file.split("/").includes("..") || file.includes("\\");
}
