import { Effect } from "effect";
import type { View } from "../policy/project-view.ts";
import { explicitRoles } from "../policy/tenet-config.ts";
import {
  Execution,
  detectLanguageManifests,
  type Command,
  executable,
  js,
  manifest,
  register,
  verification,
  workflowPath,
  entry,
  configured,
  discovered,
  runnerConfig,
  type Selection,
  type TestFact,
  environmentFacts,
  type ConfigurationFact,
  type OwnershipFact,
} from "../../graph/index.ts";
class Inventory {
  readonly config: ConfigurationFact[] = [];
  readonly ownership: OwnershipFact[] = [];
  readonly graph = new Execution();
  readonly candidates = new Set<string>();
  readonly imports = new Map<string, string[]>();
  readonly tests = new Map<string, readonly TestFact[]>();
  readonly testGaps: string[] = [];
  readonly selection: Selection[] = [];
  readonly unknownImports = new Map<string, string[]>();
  readonly roles;
  constructor(readonly view: View) {
    this.roles = explicitRoles(view.policy.config?.roles);
  }
}

function hasTests(path: string, text: string) {
  return (
    discovered.test(path) ||
    /(?:bun:test|vitest|node:test|@jest\/globals|@playwright\/test)/u.test(text)
  );
}
const syntax = Effect.fnUntraced(function* (state: Inventory, path: string, text: string) {
  const { value, gaps } = yield* state.view.graph.automationFacts(path);
  if (!value) {
    if (discovered.test(path) || runnerConfig.test(path)) state.testGaps.push(...gaps);
    state.unknownImports.set(path, [...gaps]);
    return;
  }
  state.config.push(...value.config);
  state.ownership.push(...value.ownership);
  if (value.selection) state.selection.push(value.selection);
  if (hasTests(path, text)) {
    const result = yield* state.view.graph.testFacts(path);
    if (result.value.length || discovered.test(path)) state.tests.set(path, result.value);
    state.testGaps.push(...result.gaps);
  }
  state.graph.commands.set(path, value.commands);
  state.graph.file(path);
});

const moduleFile = Effect.fnUntraced(function* (state: Inventory, path: string, text: string) {
  const imports = yield* state.view.graph.imports(path);
  const edges = imports.value.filter((edge) => !edge.typeOnly && !edge.erased);
  state.imports.set(
    path,
    edges.flatMap((edge) => (edge.to ? [edge.to] : [])),
  );
  // A global type or value declaration cannot start an executable.
  const unresolved = imports.gaps.filter((g) => !g.startsWith("Global script scope in "));
  if (unresolved.length) state.unknownImports.set(path, unresolved);
  if (js.test(path)) yield* syntax(state, path, text);
});

function relevant(path: string) {
  return (
    js.test(path) ||
    manifest.test(path) ||
    workflowPath.test(path) ||
    runnerConfig.test(path) ||
    /\.(?:md|sh|bash|zsh|py|rs)$/u.test(path)
  );
}

const read = Effect.fnUntraced(function* (state: Inventory, path: string) {
  const { view, graph } = state;
  const isExecutable = view.snapshot.file(path)?.mode === "executable";
  const candidate = executable(path, isExecutable);
  if (!candidate && !relevant(path)) return;
  const role = state.roles(path)[0] ?? (yield* view.graph.role(path)).value.role;
  if (role === "generated") return;
  if (candidate) state.candidates.add(path);
  const { value: text, gaps } = yield* view.graph.source(path);
  if (text === null) {
    graph.gaps.push(...gaps);
    if (discovered.test(path)) state.testGaps.push(...gaps);
    return;
  }
  yield* analyze(state, path, text, !candidate && role === "production");
});
const analyze = Effect.fnUntraced(function* (
  state: Inventory,
  path: string,
  text: string,
  production: boolean,
) {
  const { graph } = state;
  if (js.test(path) || path.endsWith(".py")) {
    if (production) graph.roots.add(path);
    yield* moduleFile(state, path, text);
    return;
  }
  if (!/\.(?:md|rs)$/u.test(path)) state.config.push(...environmentFacts(path, text));
  if (runnerConfig.test(path)) {
    const config = yield* configured(path, text);
    if (config.include.length || config.exclude.length) state.selection.push(config);
  }
  if (!path.endsWith(".toml") || manifest.test(path)) yield* register(graph, path, text);
});

function entryPoints({ view, graph, candidates }: Inventory) {
  graph.entries.forEach((path) => {
    if (view.snapshot.file(path)) candidates.add(path);
  });
  for (const [name, commands] of graph.commands) {
    if (!graph.roots.has(name) || name.endsWith(".md")) continue;
    for (const command of commands) {
      const target = entry(command)?.path;
      if (
        target &&
        view.snapshot.file(target) &&
        /\.(?:[cm]?[jt]sx?|sh|bash|zsh|py)$/u.test(target)
      )
        candidates.add(target);
    }
  }
}
function buildCommands(paths: readonly string[], commands: Command[]) {
  const roots = detectLanguageManifests(paths);
  const opentofu = new Map<string, Command[]>(roots.opentofu.map((root) => [root, []]));
  const bazel = new Map<string, Command[]>(roots.bazel.map((root) => [root, []]));
  for (const cmd of commands) {
    if (cmd.argv[0] === "tofu") opentofu.get(cmd.cwd)?.push(cmd);
    if (cmd.argv[0] === "bazel") {
      const root = roots.bazel.findLast(
        (dir) => dir === "." || cmd.cwd === dir || cmd.cwd.startsWith(dir + "/"),
      );
      if (root) bazel.get(root)?.push(cmd);
    }
  }
  return { opentofu, bazel };
}

const collect = Effect.fn("tenet.contracts.automation")(function* (view: View) {
  const state = new Inventory(view);
  const { graph, candidates, imports, tests, testGaps, selection } = state;
  const paths = view.snapshot.glob("**/*");
  for (const [index, path] of paths.entries()) {
    if (index && index % 16 === 0) yield* Effect.yieldNow;
    yield* read(state, path).pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          graph.gaps.push(error.message);
          if (discovered.test(path) || runnerConfig.test(path)) testGaps.push(error.message);
        }),
      ),
    );
  }
  entryPoints(state);
  const { checked, runs, active, live } = verification(state);
  for (const file of live.reached) {
    const gaps = state.unknownImports.get(file);
    if (gaps) graph.gaps.push(...gaps);
  }
  return {
    graph,
    candidates,
    imports,
    tests,
    testGaps,
    selection,
    checked,
    runs,
    active,
    live,
    builds: buildCommands(paths, checked.commands),
    config: state.config,
    ownership: state.ownership,
  };
});

export type Automation = Effect.Success<ReturnType<typeof collect>>;
type ByPolicy = WeakMap<View["policy"], ReturnType<typeof collect>>;
const analyses = new WeakMap<View["graph"], ByPolicy>();
export const automation = Effect.fnUntraced(function* (view: View) {
  const byPolicy = analyses.getOrInsertComputed(view.graph, (): ByPolicy => new WeakMap());
  const known = byPolicy.get(view.policy);
  if (known) return yield* known;
  const shared = yield* Effect.cached(collect(view));
  return yield* byPolicy.getOrInsert(view.policy, shared);
});

export const semanticChanges = Effect.fn("tenet.contracts.semanticChanges")(function* (
  before: View,
  after: View,
) {
  const base = yield* automation(before),
    head = yield* automation(after);
  const configuration = introducedConfiguration({ before: base.config, after: head.config });
  const { wrappers, duplicates } = ownershipCandidates(head);
  const changed = (fact: OwnershipFact) =>
    before.snapshot.file(fact.at.path)?.hash !== after.snapshot.file(fact.at.path)?.hash;
  const ownership = {
    wrappers: wrappers.filter(changed),
    duplicates: duplicates.filter((group) => group.some(changed)),
  };
  return { configuration, ownership, gaps: head.graph.gaps };
});

function introducedConfiguration({
  before,
  after,
}: {
  before: ConfigurationFact[];
  after: ConfigurationFact[];
}) {
  const key = (f: ConfigurationFact) => JSON.stringify([f.at.path, f.kind, f.name, f.alternative]);
  const inherited = new Map<string, number>();
  for (const f of before) {
    const id = key(f);
    inherited.set(id, (inherited.get(id) ?? 0) + 1);
  }
  const readers = new Set(after.filter((f) => f.kind === "reader").map((f) => f.name));
  const added = after.filter((f) => {
    const id = key(f);
    const count = inherited.get(id) ?? 0;
    if (!count) return true;
    inherited.set(id, count - 1);
    return false;
  });
  const unconsumed = added.filter((f) => f.kind === "producer" && !readers.has(f.name));
  return { added, unconsumed };
}

function ownershipCandidates({ ownership, imports }: Automation) {
  const callers = new Map<string, Set<string>>();
  for (const [from, targets] of imports)
    for (const to of targets) callers.getOrInsertComputed(to, () => new Set()).add(from);
  const declarations = new Map<string, OwnershipFact[]>();
  const wrappers = [];
  for (const fact of ownership) {
    if (fact.kind === "pass-through" || fact.kind === "forwarding-module") {
      const consumers = [...(callers.get(fact.at.path) ?? [])];
      wrappers.push({ ...fact, consumers, singleConsumer: consumers.length === 1 });
    } else declarations.getOrInsertComputed(fact.identity, () => []).push(fact);
  }
  const duplicates = [...declarations.values()].filter(
    (group) => new Set(group.map((f) => f.at.path)).size > 1,
  );
  return { wrappers, duplicates };
}
