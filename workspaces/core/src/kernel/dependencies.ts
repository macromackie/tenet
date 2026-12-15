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
  return identities.getOrInsertComputed(dep, () => queryId(dep.key));
}

export class Dependencies {
  failedRead = false;
  private readonly direct = new Map<Digest, Dependency>();
  private readonly manifest = new Map<Digest, Dependency>();

  record(trace: Trace<Json>): void {
    const id = dependencyId(trace.root);
    this.direct.set(id, trace.root);
    this.manifest.set(id, trace.root);
    for (const dep of trace.deps) this.manifest.set(dependencyId(dep), dep);
  }

  get deps(): Dependency[] {
    return [...this.direct.values()];
  }

  get transitive(): Dependency[] {
    return [...this.manifest.values()];
  }
}
