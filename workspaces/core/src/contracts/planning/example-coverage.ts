import { posix } from "node:path";
import { Effect } from "effect";
import { packageOwner, type PackageNode } from "../../graph/index.ts";
import { production } from "../policy/ceiling-inventory.ts";
import type { Policy, Contract } from "../policy/policy-schema.ts";
import type { View } from "../policy/project-view.ts";
import { governed } from "../policy/scope.ts";

function local(root: string, owner: PackageNode | null) {
  if (!owner || owner.virtual || owner.isPrivateHost) return false;
  return owner.root === "." || root === owner.root || root.startsWith(owner.root + "/");
}

function contractsByRoot(contracts: readonly Contract[]) {
  const byRoot = new Map<string, Contract[]>();
  for (const contract of contracts) {
    const docs = byRoot.get(contract.root);
    if (docs) docs.push(contract);
    else byRoot.set(contract.root, [contract]);
  }
  return byRoot;
}

function filesByScope(root: string, docs: Contract[], sources: Map<string, PackageNode | null>) {
  const matches = docs.map((doc) => ({ doc, applies: governed(doc) }));
  const capabilities = docs
    .flatMap((c) => c.entries?.capabilities ?? [])
    .sort((a, b) => b.length - a.length);
  const files = new Map<string, { contract: Contract; paths: string[] }>();
  for (const [path, owner] of sources) {
    if (!local(root, owner)) continue;
    const match = matches.find((m) => m.applies(path));
    if (!match) continue;
    const scope = capabilities.find((dir) => path.startsWith(dir + "/")) ?? (root || ".");
    const group = files.get(scope);
    if (group) group.paths.push(path);
    else files.set(scope, { contract: match.doc, paths: [path] });
  }
  return files;
}

function groups(contracts: readonly Contract[], sources: Map<string, PackageNode | null>) {
  const scopes = [];
  for (const [root, docs] of contractsByRoot(contracts)) {
    const files = filesByScope(root, docs, sources);
    const examples = new Set(docs.flatMap((c) => (c.example ? [posix.join(root, c.example)] : [])));
    for (const [target, { contract, paths }] of files) {
      if (paths.length >= 3)
        scopes.push({
          root,
          target,
          path: contract.path,
          paths,
          nominated: paths.some((p) => examples.has(p)),
        });
    }
  }
  return scopes;
}

export const exampleCoverage = Effect.fnUntraced(function* (view: View, policy: Policy) {
  const packages = yield* view.graph.packages(".");
  const files = yield* production(view, policy, view.snapshot.glob("**/*"));
  const sources = new Map<string, PackageNode | null>();
  for (const path of files.keys()) sources.set(path, packageOwner(packages.value, path));
  return { scopes: groups(policy.contracts, sources), gap: packages.gaps[0] };
});
