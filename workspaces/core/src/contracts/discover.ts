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
  authorityDigest,
  staleApproval,
} from "./decisions.ts";
import { explicitRoles, inspectConfig } from "./config.ts";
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

const validateExample = Effect.fn("tenet.contracts.validateExample")(function* (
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

// Unadopted standards must stay outside the digest used for ordinary checks.
const previewStandards = new WeakMap<Policy, readonly Standard[]>();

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

const documents = Effect.fnUntraced(function* (
  snapshot: Snapshot,
  graph: Graph,
  allowLegacy: boolean,
) {
  const paths = snapshot.glob("**/.contracts/**/CONTRACT.md");
  const parsed: Contract[] = [];
  for (const path of paths) {
    if (allowLegacy && !visible(path)) continue;
    const text = yield* source(snapshot, path);
    if (allowLegacy && (yield* legacyMetadata(text).pipe(Effect.orElseSucceed(() => null))))
      continue;
    const contract = yield* parseContract(path, text);
    const bound = yield* bindChecks(contract, snapshot, graph);
    if (contract.topology) {
      const file = posix.join(contract.root, contract.topology);
      yield* source(snapshot, file);
      const topologyDigest = snapshot.file(file)?.hash;
      if (!topologyDigest) return yield* invalid("Missing topology " + file);
      parsed.push({ ...bound, topologyDigest });
    } else parsed.push(bound);
  }
  const contracts = yield* resolve(parsed.sort((a, b) => compare(a.id, b.id)));
  for (const contract of contracts)
    yield* validateExample(contract, snapshot, graph.owner).pipe(
      Effect.mapError((error) => Object.assign(error, { path: contract.path })),
    );
  return contracts;
});

export const inspectPolicy = Effect.fn("tenet.contracts.inspectPolicy")(function* (
  snapshot: Snapshot,
  standards: readonly Standard[],
  graph: Graph,
  allowLegacy = false,
) {
  const settings = yield* configuration(snapshot, allowLegacy);
  const contracts = yield* documents(snapshot, graph, allowLegacy);
  const available = yield* decode(Standards, standards);
  const packs = available
    .filter((s) => settings.config?.pack.use.includes(s.id))
    .sort((a, b) => compare(a.id, b.id));
  if (packs.length !== (settings.config?.pack.use.length ?? 0))
    return yield* invalid("Adopted standard unavailable");
  const policy = {
    ...settings,
    contracts,
    packs,
    topology: yield* topology(contracts.map(topologyScope), graph),
    ...(yield* decisions(snapshot)),
  };
  const result = yield* decode(Policy, { ...policy, digest: fingerprint(["policy/2", policy]) });
  previewStandards.set(result, available);
  const record = result.ceiling_ratchet;
  if (!allowLegacy && record) {
    const digest = yield* authorityDigest(yield* indexPolicy(result), record);
    if (digest !== record.from) return { policy: result, issue: staleApproval(record) };
  }
  return { policy: result, issue: null };
}, Effect.mapError(contractsError));

export const discover = Effect.fn("tenet.contracts.discover")(function* (
  snapshot: Snapshot,
  standards: readonly Standard[],
  graph: Graph,
  allowLegacy = false,
) {
  const { policy, issue } = yield* inspectPolicy(snapshot, standards, graph, allowLegacy);
  if (issue) return yield* issue;
  return policy;
});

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
