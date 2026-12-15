import { posix } from "node:path";
import { Effect } from "effect";
import { createGraph, type Graph } from "../graph/index.ts";
import { fingerprint, type QueryRuntime } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { type DecisionRecord, parseDecisions } from "./decisions.ts";
import { parseConfig } from "./config.ts";
import { parseContract } from "./markdown.ts";
import { resolve } from "./projection.ts";
import { topology } from "./topology.ts";
import { compare, decode } from "./validate.ts";
import { type Clause, type Contract, Policy, type Standard, Standards } from "./policy.ts";
import { ContractDecisionError, ContractParseError, contractsError, invalid } from "./errors.ts";

export function governed(contract: Contract) {
  const patterns = contract.governs.map((pattern) => new Bun.Glob(pattern));
  const prefix = contract.root ? contract.root + "/" : "";
  return (path: string) =>
    path.startsWith(prefix) && patterns.some((glob) => glob.match(path.slice(prefix.length)));
}

const source = Effect.fn("tenet.contracts.source")(function* (
  snapshot: Snapshot,
  runtime: QueryRuntime,
  path: string,
) {
  const entry = (yield* runtime.run(snapshot.file, path)).value;
  if (!entry || entry.mode === "symlink")
    return yield* invalid(`Expected regular policy file ${path}`);
  const bytes = yield* snapshot.bytes(entry.hash);
  return yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    catch: (cause) => new ContractParseError({ message: "Invalid UTF-8 in " + path, cause }),
  });
});

const bindChecks = Effect.fn("tenet.contracts.bindChecks")(function* (
  contract: Contract,
  snapshot: Snapshot,
  runtime: QueryRuntime,
  graph: Graph,
) {
  if (!contract.clauses.some((clause) => clause.command)) return contract;
  const paths = new Set((yield* runtime.run(snapshot.glob, "**/*")).value);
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
      if (paths.has(path)) files.add(path);
    }
    yield* includeImports(files, runtime, graph);
    const checkFiles = [...files].sort();
    const inputs = [];
    for (const path of checkFiles)
      inputs.push({ path, entry: (yield* runtime.run(snapshot.file, path)).value });
    clauses.push({ ...clause, checkFiles, implementation: fingerprint(inputs) });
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
  for (const path of paths) {
    const text = yield* source(snapshot, runtime, path);
    for (const entry of yield* parseDecisions(path, text)) {
      if (seen.has(entry.id))
        return yield* new ContractDecisionError({ message: "Duplicate decision id " + entry.id });
      seen.add(entry.id);
      result.push(entry);
    }
  }
  return result.sort((a, b) => compare(a.id, b.id));
});

// Unadopted standards must stay outside the digest used for ordinary checks.
export const previewStandards = new WeakMap<Policy, readonly Standard[]>();

export const discover = Effect.fn("tenet.contracts.discover")(function* (
  snapshot: Snapshot,
  runtime: QueryRuntime,
  standards: readonly Standard[],
  existing?: Graph,
) {
  const graph = existing ?? (yield* createGraph(snapshot, runtime));
  const config = (yield* runtime.run(snapshot.exists, "tenet.toml")).value
    ? yield* parseConfig(yield* source(snapshot, runtime, "tenet.toml"))
    : null;
  const paths = (yield* runtime.run(snapshot.glob, "**/.contracts/**/CONTRACT.md")).value;
  const parsed: Contract[] = [];
  for (const path of paths) {
    const contract = yield* parseContract(path, yield* source(snapshot, runtime, path));
    parsed.push(yield* bindChecks(contract, snapshot, runtime, graph));
  }
  const contracts = yield* resolve(parsed.sort((a, b) => compare(a.id, b.id)));
  for (const contract of contracts)
    yield* validateExample(contract, snapshot, runtime, graph.owner);
  const available = yield* decode(Standards, standards);
  const packs = available
    .filter((s) => config?.pack.use.includes(s.id))
    .sort((a, b) => compare(a.id, b.id));
  const policy = {
    config,
    contracts,
    packs,
    topology: yield* topology(contracts),
    decisions: yield* decisions(snapshot, runtime),
  };
  const result = yield* decode(Policy, { ...policy, digest: fingerprint(policy) });
  previewStandards.set(result, available);
  return result;
}, Effect.mapError(contractsError));
