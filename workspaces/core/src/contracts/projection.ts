import { Effect, Schema } from "effect";
import type { Clause, Contract } from "./policy.ts";
import type { Comparison } from "./changes.ts";
import { ContractProjectionError } from "./errors.ts";
import { ClauseId, decode, unique } from "./validate.ts";

const Projection = Schema.Struct({ clause: ClauseId, parents: Schema.Array(ClauseId) });
type Projection = typeof Projection.Type;

export function projectionError(message: string, path?: string) {
  return new ContractProjectionError(path ? { message, path } : { message });
}

export const ordered = Effect.fnUntraced(function* (
  edges: ReadonlyMap<string, readonly string[]>,
  label: string,
  paths?: ReadonlyMap<string, string>,
) {
  const pending = new Map<string, number>();
  const children = new Map<string, Set<string>>();
  const ready: string[] = [];
  for (const [id, parents] of edges) {
    if (!parents.length) ready.push(id);
    else pending.set(id, new Set(parents).size);
    for (const parent of parents) {
      if (!edges.has(parent)) return yield* projectionError(`Unknown ${label} reference ${parent}`);
      children.getOrInsertComputed(parent, () => new Set()).add(id);
    }
  }
  drain(ready, children, pending);
  const cycle = pending.keys().next().value;
  if (cycle) return yield* projectionError(label + " cycle at " + cycle, paths?.get(cycle));
  return ready;
});

function drain(ready: string[], children: Map<string, Set<string>>, pending: Map<string, number>) {
  for (const id of ready) {
    for (const child of children.get(id) ?? []) {
      const remaining = (pending.get(child) ?? 0) - 1;
      if (remaining) pending.set(child, remaining);
      else {
        pending.delete(child);
        ready.push(child);
      }
    }
  }
}

export const resolve = Effect.fn("tenet.contracts.resolve")(function* (
  contracts: readonly Contract[],
) {
  const ids = new Set<string>();
  const paths = new Map<string, string>();
  const names = new Map<string, string>();
  for (const contract of contracts) {
    yield* unique(ids, contract.id, "contract id").pipe(
      Effect.mapError((e) => Object.assign(e, { path: contract.path })),
    );
    for (const clause of contract.clauses) {
      paths.set(clause.id, contract.path);
      names.set(contract.path + clause.id.slice(contract.id.length), clause.id);
    }
  }
  const edges = new Map<string, readonly string[]>();
  const result: Contract[] = [];
  for (const contract of contracts) {
    const clauses: Clause[] = [];
    for (const clause of contract.clauses) {
      const parents: string[] = [];
      for (const link of clause.parents) {
        const parent = names.get(link);
        if (!parent)
          return yield* projectionError(
            `Unresolved Implements link ${link} in ${clause.id}`,
            contract.path,
          );
        parents.push(parent);
      }
      const projection = yield* decode(Projection, { clause: clause.id, parents });
      edges.set(clause.id, projection.parents);
      clauses.push({ ...clause, parents: projection.parents });
    }
    result.push({ ...contract, clauses });
  }
  yield* ordered(edges, "projection", paths);
  return result;
});

type Children = ReadonlyMap<string, ReadonlySet<string>>;

export function reverse(
  contracts: readonly Contract[],
  matches: ReadonlyMap<string, Comparison>,
): Children {
  const children = new Map<string, Set<string>>();
  function link(from: string, to: string) {
    const ids = children.get(from) ?? new Set<string>();
    ids.add(to);
    children.set(from, ids);
  }

  for (const contract of contracts) {
    for (const { id, parents } of contract.clauses) {
      for (const parent of parents) link(parent, id);
    }
  }
  // A path on either side of a replacement selects the other side's descendants too.
  for (const [id, { successors }] of matches) {
    for (const { clause } of successors) {
      if (id === clause.id) continue;
      link(id, clause.id);
      link(clause.id, id);
    }
  }
  return children;
}

export function descendants(roots: Iterable<string>, children: Children) {
  const ids = new Set(roots);
  for (const id of ids) {
    for (const child of children.get(id) ?? []) ids.add(child);
  }
  return ids;
}
