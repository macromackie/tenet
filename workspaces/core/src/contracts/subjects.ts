import { posix } from "node:path";
import { Effect } from "effect";
import { contractsError, type ReadError } from "./errors.ts";
import type { Project, View, Cell, Contract, Obligation } from "./index.ts";
import { indexPolicy } from "./changes.ts";
import { canonical, requirements, obligation, type Requirement } from "./requirements.ts";
import { bindRatchet, production } from "./adoption.ts";
import { callable } from "./ratchet.ts";
import { governed } from "./scope.ts";
import { executionTargets, source } from "./targets.ts";

export type Subject = {
  subject: string;
  target: string;
  discovery?: boolean;
  members?: readonly string[];
};
type Paths = ReadonlySet<string> | null;

export function within(path: string, root: string) {
  return root === "." || path === root || path.startsWith(root + "/");
}

export const files = Effect.fn("tenet.contracts.files")(function* (view: View) {
  return (yield* view.runtime.run(view.snapshot.glob, "**/*")).value;
});

function discovery(target = "."): Subject {
  return { subject: target, target, discovery: true };
}

const declarations = Effect.fn("tenet.contracts.declarations")(function* (
  view: View,
  paths: readonly string[],
  rule: Requirement,
) {
  const result: Subject[] = [];
  for (const target of paths) {
    if (!source.test(target)) continue;
    const { value: facts } = yield* view.runtime.run(view.graph.facts, target);
    if (facts.gaps.length) result.push(discovery(target));
    if (!facts.value) continue;
    if (rule.domain === "edge") {
      for (const edge of facts.value.imports) result.push({ subject: edge.id, target });
      continue;
    }
    for (const symbol of facts.value.symbols) {
      if (rule.clause === "universal@1#function-ceiling" && !callable(symbol)) continue;
      result.push({ subject: symbol.id, target });
    }
  }
  return result;
});

const components = Effect.fn("tenet.contracts.components")(function* (
  view: View,
  selected: Paths,
  runtime: boolean,
) {
  const query = runtime ? view.graph.runtimeComponents : view.graph.components;
  const { value: groups } = yield* view.runtime.run(query, ".");
  const result: Subject[] = [];
  for (const group of groups.value) {
    const target = group[0];
    if (target && (!selected || group.some((path) => selected.has(path))))
      result.push({ subject: JSON.stringify(group), target, members: group });
  }
  if (groups.gaps.length && !result.length) result.push(discovery());
  return result;
});

function targets(paths: readonly string[], rule: Requirement) {
  const tool = rule.binding.kind === "native" ? rule.binding.tool : "tsc";
  const result: Subject[] = [];
  for (const { root, config, paths: members } of executionTargets(tool, paths).values()) {
    const prefix = root === "." ? "" : root + "/";
    let subject = root;
    if (rule.binding.kind === "embedded") {
      if (paths.includes(prefix + "package.json")) subject = prefix + "package.json";
      else if (config) subject = prefix + config;
      else continue;
    }
    result.push({ subject, target: root, members });
  }
  return result;
}

const packages = Effect.fn("tenet.contracts.packages")(function* (
  view: View,
  selected: Paths,
  rule: Requirement,
) {
  const { value: packages } = yield* view.runtime.run(view.graph.packages, ".");
  const native = rule.binding.kind === "native" || rule.clause === "typescript@1#strict-tsconfig";
  const available = native
    ? targets(yield* files(view), rule)
    : packages.value.map((pkg) => ({ subject: pkg.manifest, target: pkg.root }));
  const result: Subject[] = available.filter(
    ({ target }) => !selected || [...selected].some((path) => within(path, target)),
  );
  if (packages.gaps.length) result.push(discovery());
  return result;
});

const collect = Effect.fn("tenet.contracts.collect")(function* (
  view: View,
  rule: Requirement,
  selected: Paths,
): Effect.fn.Return<Subject[], ReadError> {
  if (selected?.size === 0) return [];
  switch (rule.domain) {
    case "repository":
      return [{ subject: ".", target: "." }];
    case "contract":
      return (rule.contract ? [rule.contract] : view.policy.contracts)
        .filter((c) => !selected || selected.has(c.path) || [...selected].some(governed(c)))
        .map((c) => ({ subject: c.id, target: c.path }));
    case "component":
      return yield* components(view, selected, rule.clause === "universal@1#acyclic-components");
    case "package":
      return yield* packages(view, selected, rule);
    default: {
      const candidates = (yield* files(view)).filter((path) => !selected || selected.has(path));
      const paths = rule.ceilingPolicy
        ? [...(yield* production(view, rule.ceilingPolicy, candidates)).keys()]
        : candidates;
      if (rule.domain === "file") return paths.map((path) => ({ subject: path, target: path }));
      return yield* declarations(view, paths, rule);
    }
  }
});

export function subjects(view: View, selected: Paths) {
  const cache = new Map<string, Subject[]>();
  return Effect.fnUntraced(function* (rule: Requirement, wide: boolean) {
    if (rule.contract) return yield* collect(view, rule, wide ? null : selected);
    const group =
      rule.domain === "file" && !rule.ceilingPolicy
        ? "file"
        : [rule.domain, rule.clause, rule.binding, rule.revision];
    const key = JSON.stringify([group, wide]);
    const result = cache.get(key) ?? (yield* collect(view, rule, wide ? null : selected));
    cache.set(key, result);
    return result;
  });
}

type Index = {
  byPath: Map<string, Obligation[]>;
  components: Map<string, readonly string[]>;
  shared: Obligation[];
};

function register(index: Index, rule: Requirement, cell: Cell, subject: Subject) {
  const item = obligation(rule, cell, subject);
  if (!item) return;
  if (subject.members) {
    for (const path of subject.members) {
      index.byPath.getOrInsertComputed(path, () => []).push(item);
      if (rule.domain === "component") index.components.set(path, subject.members);
    }
  } else if (subject.target === "." || rule.domain === "repository") {
    index.shared.push(item);
  } else {
    index.byPath.getOrInsertComputed(subject.target, () => []).push(item);
  }
}

const prerequisiteIndex = Effect.fn("tenet.contracts.prerequisiteIndex")(function* (
  project: Project,
  cell: Cell,
) {
  const policy = cell.startsWith("base/") ? project.base.policy : project.head.policy;
  const view = cell.endsWith("/base") ? project.base : project.head;
  const index: Index = { byPath: new Map(), components: new Map(), shared: [] };
  const all = subjects(view, null);
  for (const rule of (yield* requirements(yield* indexPolicy(policy))).values()) {
    if (rule.clause === canonical || rule.binding.kind === "semantic") continue;
    for (const subject of yield* all(rule, true)) register(index, rule, cell, subject);
  }
  return index;
});

const prerequisites = new WeakMap<Project, Map<Cell, Index>>();

export const examplePrerequisites = Effect.fn("tenet.contracts.examplePrerequisites")(function* (
  project: Project,
  contract: Contract,
  cell: Cell,
) {
  if (!contract.example) return [];
  const path = posix.join(contract.root, contract.example);
  const cells = prerequisites.getOrInsertComputed(project, () => new Map<Cell, Index>());
  const index = cells.get(cell) ?? (yield* prerequisiteIndex(project, cell));
  cells.set(cell, index);
  const items = new Set(index.shared);
  for (const member of index.components.get(path) ?? [path]) {
    for (const item of index.byPath.get(member) ?? []) items.add(item);
  }
  const result = [...items];
  yield* bindRatchet(project, result);
  return result;
}, Effect.mapError(contractsError));
