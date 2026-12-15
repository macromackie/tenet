import { posix } from "node:path";
import { Effect } from "effect";
import { createGraph, type Graph } from "../graph/index.ts";
import { fingerprint, type QueryRuntime } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { indexPolicy } from "./changes.ts";
import {
  type CeilingRatchet,
  type DecisionRecord,
  parseDecisionDocument,
  validateAuthority,
} from "./decisions.ts";
import { explicitRoles, inspectConfig } from "./config.ts";
import { parseContract } from "./markdown.ts";
import { resolve } from "./projection.ts";
import { reader, source } from "./source.ts";
import { legacyMetadata, visible } from "./legacy.ts";
import { topology } from "./topology.ts";
import { compare, decode } from "./validate.ts";
import { type Clause, type Contract, Policy, type Standard, Standards } from "./policy.ts";
import { ContractConfigError, ContractDecisionError, contractsError, invalid } from "./errors.ts";

import { governed, topologyScope } from "./scope.ts";

const checkInputs = Effect.fnUntraced(function* (
  files: Set<string>,
  paths: Set<string>,
  runtime: QueryRuntime,
  snapshot: Snapshot,
) {
  const checkFiles = [...files].sort();
  const inputs = [];
  for (const path of checkFiles) {
    if (!paths.has(path)) return yield* invalid("Check imports an auxiliary input: " + path);
    inputs.push({ path, entry: (yield* runtime.run(snapshot.file, path)).value });
  }
  return { checkFiles, implementation: fingerprint(inputs) };
});

const bindChecks = Effect.fn("tenet.contracts.bindChecks")(function* (
  contract: Contract,
  snapshot: Snapshot,
  runtime: QueryRuntime,
  graph: Graph,
) {
  if (!contract.clauses.some((clause) => clause.command)) return contract;
  const paths = new Set((yield* runtime.run(snapshot.glob, "**/*")).value);
  const generated = (yield* runtime.run(snapshot.generated, ".")).value;
  const clauses: Clause[] = [];
  for (const clause of contract.clauses) {
    if (!clause.command) {
      clauses.push(clause);
      continue;
    }
    const files = new Set<string>();
    for (const arg of clause.command) {
      const file = arg.replace(/^--?[^=]+=/u, "");
      if (!file || posix.isAbsolute(file)) continue;
      const path = posix.join(contract.root, file);
      if (generated.some((input) => input.path === path))
        return yield* invalid("A declared check cannot use an auxiliary generated input: " + path);
      if (paths.has(path)) files.add(path);
    }
    yield* includeImports(files, runtime, graph);
    clauses.push({ ...clause, ...(yield* checkInputs(files, paths, runtime, snapshot)) });
  }
  return { ...contract, clauses };
});

const includeImports = Effect.fn("tenet.contracts.includeImports")(function* (
  files: Set<string>,
  runtime: QueryRuntime,
  graph: Graph,
) {
  for (const path of files) {
    const { value: imports } = yield* runtime.run(graph.imports, path);
    for (const edge of imports.value) {
      if (edge.to && !edge.external) files.add(edge.to);
    }
  }
});

const validateExample = Effect.fn("tenet.contracts.validateExample")(function* (
  contract: Contract,
  snapshot: Snapshot,
  runtime: QueryRuntime,
  owner: Graph["owner"],
) {
  if (!contract.example) return;
  const path = posix.join(contract.root, contract.example);
  const entry = (yield* runtime.run(snapshot.file, path)).value;
  if (!entry || entry.mode === "symlink" || !governed(contract)(path))
    return yield* invalid(`Invalid example ${path} for ${contract.id}`);
  const expected = (yield* runtime.run(owner, contract.path)).value;
  const actual = (yield* runtime.run(owner, path)).value;
  if (expected.gaps.length || actual.gaps.length || expected.value?.root !== actual.value?.root)
    return yield* invalid(`Invalid example package for ${path} in ${contract.id}`);
});

const decisions = Effect.fn("tenet.contracts.decisions")(function* (
  snapshot: Snapshot,
  runtime: QueryRuntime,
) {
  const paths = (yield* runtime.run(snapshot.glob, "**/.contracts/decisions.yaml")).value;
  const seen = new Set<string>();
  const result: DecisionRecord[] = [];
  let ceiling_ratchet: CeilingRatchet | undefined;
  for (const path of paths) {
    const text = yield* source(snapshot, runtime, path);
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
export const previewStandards = new WeakMap<Policy, readonly Standard[]>();

const configuration = Effect.fnUntraced(function* (
  snapshot: Snapshot,
  runtime: QueryRuntime,
  allowLegacy: boolean,
) {
  const exists = (yield* runtime.run(snapshot.exists, "tenet.toml")).value;
  const inspection = yield* inspectConfig(
    exists ? yield* source(snapshot, runtime, "tenet.toml") : null,
  );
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
    for (const path of (yield* runtime.run(snapshot.glob, "**/*")).value) {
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
  runtime: QueryRuntime,
  graph: Graph,
  allowLegacy: boolean,
) {
  const paths = (yield* runtime.run(snapshot.glob, "**/.contracts/**/CONTRACT.md")).value;
  const parsed: Contract[] = [];
  for (const path of paths) {
    if (allowLegacy && !visible(path)) continue;
    const text = yield* source(snapshot, runtime, path);
    if (allowLegacy && (yield* legacyMetadata(text).pipe(Effect.orElseSucceed(() => null))))
      continue;
    const contract = yield* parseContract(path, text);
    const bound = yield* bindChecks(contract, snapshot, runtime, graph);
    if (contract.topology) {
      const file = posix.join(contract.root, contract.topology);
      const topologyDigest = fingerprint(yield* source(snapshot, runtime, file));
      parsed.push({ ...bound, topologyDigest });
    } else parsed.push(bound);
  }
  const contracts = yield* resolve(parsed.sort((a, b) => compare(a.id, b.id)));
  for (const contract of contracts)
    yield* validateExample(contract, snapshot, runtime, graph.owner).pipe(
      Effect.mapError((error) => Object.assign(error, { path: contract.path })),
    );
  return contracts;
});

export const discover = Effect.fn("tenet.contracts.discover")(function* (
  snapshot: Snapshot,
  runtime: QueryRuntime,
  standards: readonly Standard[],
  existing?: Graph,
  allowLegacy = false,
) {
  const graph = existing ?? (yield* createGraph(snapshot, runtime));
  const settings = yield* configuration(snapshot, runtime, allowLegacy);
  const contracts = yield* documents(snapshot, runtime, graph, allowLegacy);
  const available = yield* decode(Standards, standards);
  const packs = available
    .filter((s) => settings.config?.pack.use.includes(s.id))
    .sort((a, b) => compare(a.id, b.id));
  const policy = {
    ...settings,
    contracts,
    packs,
    topology: yield* topology(contracts.map(topologyScope), reader(runtime), graph),
    ...(yield* decisions(snapshot, runtime)),
  };
  const result = yield* decode(Policy, { ...policy, digest: fingerprint(policy) });
  if (result.ceiling_ratchet)
    yield* validateAuthority(yield* indexPolicy(result), result.ceiling_ratchet);
  previewStandards.set(result, available);
  return result;
}, Effect.mapError(contractsError));
