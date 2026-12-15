import { Effect } from "effect";
import { QueryCycleError } from "./errors.ts";
import { queryId } from "./fingerprint.ts";
import type { Dependency, Digest, Json, Trace } from "./index.ts";

export class WaitGraph {
  private readonly edges = new Map<Digest, Map<Digest, number>>();

  private reaches(from: Digest, target: Digest): boolean {
    const pending = new Set([from]);
    for (const id of pending) {
      if (id === target) return true;
      for (const child of this.edges.get(id)?.keys() ?? []) pending.add(child);
    }
    return false;
  }

  wait<A, E, R>(parent: Digest, child: Digest, name: string, work: Effect.Effect<A, E, R>) {
    const enter = Effect.suspend(() => {
      if (this.reaches(child, parent)) {
        return Effect.fail(
          new QueryCycleError({ message: `Query cycle waiting for ${name} (${child})` }),
        );
      }
      const edges = this.edges.get(parent) ?? new Map<Digest, number>();
      edges.set(child, (edges.get(child) ?? 0) + 1);
      this.edges.set(parent, edges);
      return Effect.succeed(edges);
    });
    return Effect.acquireUseRelease(
      enter,
      () => work,
      (edges) =>
        Effect.sync(() => {
          const count = edges.get(child) ?? 0;
          if (count > 1) edges.set(child, count - 1);
          else edges.delete(child);
          if (!edges.size) this.edges.delete(parent);
        }),
    );
  }
}

// All readers of a completed query share its immutable dependency objects.
const identities = new WeakMap<Dependency, Digest>();
export function dependencyId(dep: Dependency) {
  return identities.get(dep) ?? queryId(dep.key);
}

export class Dependencies {
  failedRead = false;
  private readonly direct = new Map<Digest, Dependency>();
  record(trace: Trace<Json>): void {
    this.direct.set(dependencyId(trace.root), trace.root);
  }

  get deps(): Dependency[] {
    return [...this.direct.values()];
  }
}

const children = new WeakMap<Dependency, readonly Dependency[]>();
const empty: readonly Dependency[] = Object.freeze([]);

export function direct(dep: Dependency) {
  return children.get(dep) ?? empty;
}

function immutable(value: Json) {
  if (!value || typeof value !== "object") return;
  for (const child of Object.values(value)) immutable(child);
  Object.freeze(value);
}

export function node(dep: Dependency, deps: readonly Dependency[], id?: Digest) {
  const key = structuredClone(dep.key);
  immutable(key);
  const root = Object.freeze({ key, hash: dep.hash });
  if (id) identities.set(root, id);
  if (deps.length) children.set(root, Object.freeze([...deps]));
  return root;
}

export function dependency(dep: Dependency, deps: readonly Dependency[]) {
  return node(dep, deps);
}

export function expand(deps: readonly Dependency[]) {
  const seen = new Map<Digest, Dependency>();
  const stack = [...deps].reverse();
  while (stack.length) {
    const dep = stack.pop();
    if (!dep || seen.has(dependencyId(dep))) continue;
    seen.set(dependencyId(dep), dep);
    const edges = direct(dep);
    for (let i = edges.length - 1; i >= 0; i--) {
      const edge = edges[i];
      if (edge) stack.push(edge);
    }
  }
  return [...seen.values()];
}
