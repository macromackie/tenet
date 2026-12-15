import { Effect, Schema } from "effect";
import type { Obligation } from "../contracts/index.ts";
import * as K from "../kernel/index.ts";
import { decodeEvidence } from "./decode.ts";
import { integrity, invalid } from "./errors.ts";
import type { Proof, StoredProof } from "./proof.ts";

const Group = Schema.Array(
  Schema.Struct({
    key: K.Key.check(Schema.makeFilter((key) => key.name.trim().length > 0)),
    hash: K.Digest,
    children: Schema.optionalKey(K.Digest),
  }),
);
type Edge = (typeof Group.Type)[number];
type Objects = Map<K.Digest, K.Json>;

class View {
  private readonly results = new Map<K.Digest, K.Digest>();
  private readonly branches = new Map<K.Digest, K.Digest | null>();
  readonly groups = new Set<K.Digest>();

  accepts(id: K.Digest, hash: K.Digest) {
    return this.results.getOrInsert(id, hash) === hash;
  }

  // A repeated key on a path would need two different child sets, or a
  // content-addressed group containing its own digest.
  bind(flat: boolean, id: K.Digest, children?: K.Digest) {
    if (flat) return !children;
    const group = children ?? null;
    return this.branches.getOrInsert(id, group) === group;
  }
}

export class DependencySets {
  private readonly views = new Map<string, View>();
  private readonly records = new Map<string, Edge>();
  private readonly groups = new Map<string, K.Digest>();
  private readonly nodes = new WeakMap<K.Dependency, Edge>();

  constructor(private readonly objects: Objects) {}

  store(trace: Proof["trace"], item: Obligation) {
    const view = this.views.getOrInsertComputed(item.cell, () => new View());
    const semantic = item.binding.kind === "semantic";
    const deps = semantic ? K.expandDependencies(trace.deps) : trace.deps;
    const key = this.group(view, deps, semantic || trace.root.key.name === "evidence.authority");
    return key ? Effect.succeed(key) : Effect.fail(invalid("Conflicting dependencies"));
  }

  private childGroup(view: View, dep: K.Dependency, edges: readonly K.Dependency[]) {
    const key = this.nodes.get(dep)?.children;
    return key && view.groups.has(key) ? key : this.group(view, edges, false);
  }

  private group(view: View, deps: readonly K.Dependency[], flat: boolean): K.Digest | undefined {
    const members: Edge[] = [];
    const seen = new Set<K.Digest>();
    const ids: string[] = [];
    for (const dep of deps) {
      const id = K.dependencyId(dep);
      if (seen.has(id) || !view.accepts(id, dep.hash)) return;
      seen.add(id);
      const edges = flat ? [] : K.direct(dep);
      let children: K.Digest | undefined;
      if (edges.length) {
        children = this.childGroup(view, dep, edges);
        if (!children) return;
      }
      if (!view.bind(flat, id, children)) return;
      const identity = id + dep.hash + (children ?? "");
      const record = this.records.getOrInsertComputed(identity, () =>
        children ? { key: dep.key, hash: dep.hash, children } : dep,
      );
      if (!flat) this.nodes.set(dep, record);
      members.push(record);
      ids.push(identity);
    }
    const digest = this.groups.getOrInsertComputed(ids.join("|"), () => {
      const key = K.fingerprint(members);
      this.objects.set(key, members);
      return key;
    });
    view.groups.add(digest);
    return digest;
  }
}

function flattened(proof: StoredProof) {
  return (
    proof.obligation.binding.kind === "semantic" ||
    proof.trace.root.key.name === "evidence.authority"
  );
}

export const loadDependencies = Effect.fnUntraced(function* <E, R>(
  proofs: Iterable<StoredProof>,
  objects: Objects,
  load: (key: K.Digest) => Effect.Effect<unknown, E, R>,
) {
  const views = new Map<string, View>();
  const decoded = new Map<K.Digest, typeof Group.Type>();
  for (const proof of proofs) {
    const view = views.getOrInsertComputed(proof.obligation.cell, () => new View());
    const flat = flattened(proof);
    const pending = new Set([proof.trace.deps]);
    for (const key of pending) {
      if (view.groups.has(key)) continue;
      let deps = decoded.get(key);
      if (!deps) {
        deps = yield* decodeEvidence(Group, yield* load(key));
        yield* integrity(K.fingerprint(deps) === key, "Dependency manifest hash mismatch");
        decoded.set(key, deps);
        objects.set(key, deps);
      }
      const seen = new Set<K.Digest>();
      for (const dep of deps) {
        const id = K.dependencyId(dep);
        if (seen.has(id) || !view.accepts(id, dep.hash))
          return yield* invalid("Conflicting dependencies");
        seen.add(id);
        if (!view.bind(flat, id, dep.children))
          return yield* invalid("Cyclic or inconsistent dependency");
        if (dep.children) pending.add(dep.children);
      }
      view.groups.add(key);
    }
  }
});
