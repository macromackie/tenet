import { Effect } from "effect";
import { createGraph, makeParseCache } from "../../graph/index.ts";
import {
  hashBytes,
  fingerprint,
  Path,
  type Snapshot,
  type Member,
  type Entry,
} from "../../snapshot/index.ts";
import { contractsError } from "../policy/errors.ts";
import { decode, compare, sortedText } from "../policy/policy-values.ts";
import { GovernedFile } from "./policy-pressure.ts";
import type { View } from "../policy/project-view.ts";
import type { ExampleVisibility } from "../policy/policy-schema.ts";
import { inventory } from "./inventory.ts";
import { footprint } from "./footprint.ts";
import { matchRole } from "./example-role.ts";
import { example, hazardStatus, type ExampleEvidence } from "./examples.ts";
import { rankContracts, guidance } from "./ranking.ts";
import { conventions } from "./conventions.ts";
import { adopted, moduleAt, ownership, missingExample, type Guide } from "./guide.ts";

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
      new Bun.Glob(pattern).match(path) ? sortedText([...glob(pattern), path]) : glob(pattern);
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
      return next ? sortedText([...snapshot.list(dir), prefix + next]) : snapshot.list(dir);
    },
    glob: include(snapshot.glob),
    projectedGlob: include(snapshot.projectedGlob),
  };
}

type Request = {
  view: View;
  path: string | null;
  evidence: readonly ExampleEvidence[];
  unavailable: boolean;
};

const browse = Effect.fn("tenet.contracts.browse")(
  function* (input: Request) {
    const { view } = input;
    const path = input.path === null ? null : yield* decode(Path, input.path);
    const { inventory: catalog, examples } = yield* inventory(input);
    if (!path) return { inventory: catalog, guide: null, edits: [] };
    const hypothetical = !view.snapshot.projectedFile(path);
    const snapshot = hypothetical ? proposed(view.snapshot, path) : view.snapshot;
    const graph = hypothetical ? yield* createGraph(snapshot, yield* makeParseCache()) : view.graph;
    const result = yield* describe({
      view: { policy: view.policy, graph, snapshot },
      path,
      hypothetical,
      visibility: examples,
    });
    return { inventory: catalog, ...result };
  },
  Effect.scoped,
  Effect.mapError(contractsError),
);

const locate = Effect.fn("tenet.contracts.placement")(function* (
  ...[view, path, evidence]: [view: View, path: string, evidence: readonly ExampleEvidence[]]
) {
  const result = yield* browse({ view, path, evidence, unavailable: false });
  if (!result.guide) return yield* Effect.die("Missing path guide");
  return result.guide;
});
export const placement = Object.assign(locate, { browse });

type Target = {
  view: View;
  path: string;
  hypothetical: boolean;
  visibility: ReadonlyMap<string, ExampleVisibility>;
};

const describe = Effect.fnUntraced(function* ({ view, path, hypothetical, visibility }: Target) {
  const { policy, graph } = view;
  const pkg = yield* graph.owner(path);
  const assignment = yield* graph.role(path);
  const role = assignment.value.role;
  const owner = pkg.gaps.length ? null : pkg.value;
  const module = moduleAt(policy.topology, path);
  const permittedRole = assignment.gaps.length ? "production" : role;
  const location = ownership(module, owner, permittedRole, policy.topology, path);
  const matches = rankContracts({ contracts: policy.contracts, path });
  const contracts = matches.map((match) => match.contract);
  const policyWeight = GovernedFile.measure(path, location.owner, contracts);
  const architecturalRole = yield* matchRole({ view, path, owner, hypothetical });
  const { neighbors, ...candidate } = yield* example({
    view,
    matches,
    path,
    owner,
    visibility,
    architecturalRole,
  });
  const reverse = yield* graph.reverse(path);
  const facts = yield* graph.facts(path);
  const gaps = [...pkg.gaps, ...assignment.gaps, ...reverse.gaps, ...facts.gaps];
  gaps.push(...exampleGaps({ path, architecturalRole, ...candidate }));
  if (module && !module.declared) gaps.push("Undeclared module " + module.name);
  const related = yield* footprint({ view, path, owner, contracts, reverse: reverse.value });
  const guide = {
    path,
    hypothetical,
    owner: policyWeight.owner,
    policyWeight,
    module: module?.name ?? null,
    role,
    ...guidance(matches, neighbors),
    adopted: adopted(policy, path, role),
    architecturalRole,
    ...(yield* conventions({ view, path, owner, role })),
    ...candidate,
    allowed: location.allowed_dependencies,
    hazards: hazardStatus(policy, path).hazards,
    effects: sortedText(facts.value?.effects ?? []),
    footprint: related.footprint,
    gaps: sortedText(gaps),
  } satisfies Guide;
  return { guide, edits: related.edits };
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
