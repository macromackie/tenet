import { Effect } from "effect";
import { createGraph, makeParseCache } from "../graph/index.ts";
import {
  hashBytes,
  fingerprint,
  Path,
  type Snapshot,
  type Member,
  type Entry,
} from "../snapshot/index.ts";
import { contractsError } from "./errors.ts";
import { decode, compare } from "./validate.ts";
import type { Contract } from "./policy.ts";
import type { View } from "./project.ts";
import { footprint } from "./footprint.ts";
import { matchRole } from "./example-role.ts";
import { example, hazardStatus, type ExampleEvidence } from "./examples.ts";
import { rankContracts } from "./ranking.ts";
import { evaluateName } from "./naming.ts";
import { conventions } from "./conventions.ts";
import { sorted, moduleAt, ownership, missingExample, type Guide } from "./guide.ts";

function proposed(snapshot: Snapshot, path: string): Snapshot {
  const hash = hashBytes(new Uint8Array());
  const entry: Entry = { hash, mode: "file" };
  const item: Member = { path, entry, lane: "ordinary" };
  const members = [...snapshot.manifest.members.filter((m) => m.path !== path), item].sort((a, b) =>
    compare(a.path, b.path),
  );
  const id = fingerprint(["tenet.tree/2", members]);
  function include(glob: Snapshot["glob"]) {
    return (pattern: string) =>
      new Bun.Glob(pattern).match(path) ? sorted([...glob(pattern), path]) : glob(pattern);
  }
  return {
    id,
    manifest: { id, members, schema: "tenet.tree/2" },
    file: (p) => (p === path ? entry : snapshot.file(p)),
    projectedFile: (p) => (p === path ? entry : snapshot.projectedFile(p)),
    bytes: (h) => (h === hash ? Effect.succeed(new Uint8Array()) : snapshot.bytes(h)),
    list: (dir) => {
      const prefix = dir === "." ? "" : dir + "/";
      const next = path.startsWith(prefix) ? path.slice(prefix.length).split("/")[0] : null;
      return next ? sorted([...snapshot.list(dir), prefix + next]) : snapshot.list(dir);
    },
    glob: include(snapshot.glob),
    projectedGlob: include(snapshot.projectedGlob),
  };
}

export const placement = Effect.fn("tenet.contracts.placement")(
  function* (view: View, raw: string, evidence: readonly ExampleEvidence[]) {
    const path = yield* decode(Path, raw);
    const hypothetical = !view.snapshot.projectedFile(path);
    const snapshot = hypothetical ? proposed(view.snapshot, path) : view.snapshot;
    const graph = hypothetical ? yield* createGraph(snapshot, yield* makeParseCache()) : view.graph;
    return yield* describe(
      { policy: view.policy, graph, snapshot },
      path,
      hypothetical,
      hypothetical ? evidence.filter((p) => p.path !== path) : evidence,
    );
  },
  Effect.scoped,
  Effect.mapError(contractsError),
);
const describe = Effect.fnUntraced(function* (
  view: View,
  path: string,
  hypothetical: boolean,
  evidence: readonly ExampleEvidence[],
) {
  const { policy, graph } = view;
  const pkg = yield* graph.owner(path);
  const role = (yield* graph.role(path)).value.role;
  const owner = pkg.gaps.length ? null : pkg.value;
  const module = moduleAt(policy.topology, path);
  const location = ownership(module, owner, role);
  const name = evaluateName({ path, owner, role, snapshot: view.snapshot });
  const { matches, localContracts, defaultContracts } = rankContracts({
    contracts: policy.contracts,
    path,
  });
  const contracts = matches.map((match) => match.contract);
  const architecturalRole = yield* matchRole({ view, path, owner, hypothetical });
  const candidate = yield* example({ view, matches, path, owner, evidence, architecturalRole });
  const reverse = yield* graph.reverse(path);
  const facts = yield* graph.facts(path);
  const gaps = [...pkg.gaps, ...reverse.gaps, ...facts.gaps];
  gaps.push(...exampleGaps({ path, architecturalRole, ...candidate }));
  if (module && !module.declared) gaps.push("Undeclared module " + module.name);
  return {
    path,
    hypothetical,
    owner: location.owner ?? localOwner(contracts),
    module: module?.name ?? null,
    role,
    nameConforms: name.conforms,
    nameReason: name.reason,
    suggestedName: name.suggestion,
    localContracts,
    defaultContracts,
    architecturalRole,
    ...(yield* conventions({ view, path, owner, role })),
    ...candidate,
    allowed: location.allowed_dependencies,
    hazards: hazardStatus(policy, path).hazards,
    clauses: sorted(contracts.flatMap((c) => c.clauses.map((a) => a.id))),
    effects: sorted(facts.value?.effects ?? []),
    footprint: footprint(view, path, owner, contracts, reverse.value),
    gaps: sorted(gaps),
  } satisfies Guide;
});

function exampleGaps({
  path,
  architecturalRole: { role },
  example,
  exampleMatch,
}: Pick<Guide, "path" | "architecturalRole" | "example" | "exampleMatch">) {
  const gaps = [];
  if (!example) gaps.push(missingExample(path));
  if (role && exampleMatch !== "role") gaps.push("No verified " + role + " example for " + path);
  return gaps;
}

function localOwner(contracts: readonly Contract[]) {
  return contracts.toSorted((a, b) => b.root.length - a.root.length)[0]?.owner ?? null;
}
