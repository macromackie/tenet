import { posix } from "node:path";
import { Effect } from "effect";
import type { Graph } from "../../graph/index.ts";
import { fingerprint, type Snapshot } from "../../snapshot/index.ts";
import { invalid } from "./errors.ts";
import type { Clause, Contract } from "./policy-schema.ts";

function unsafeChecker(file: string) {
  return posix.isAbsolute(file) || file.split("/").includes("..") || file.includes("\\");
}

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

export const bindChecks = Effect.fn("tenet.contracts.bindChecks")(function* (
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
