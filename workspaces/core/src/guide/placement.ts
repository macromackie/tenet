import { Effect } from "effect";
import type { Project, View } from "../contracts/index.ts";
import { explicitRoles, placement } from "../contracts/index.ts";
import type { Sealed } from "../evidence/index.ts";
import {
  classifyFileRole,
  readGeneratedPatterns,
  type FileRole,
  type PackageNode,
} from "../graph/index.ts";
import { readError } from "./errors.ts";
import { currentProject, moduleAt, obligations, ownership, sorted } from "./dependencies.ts";
import { example, hazardStatus } from "./examples.ts";
import { footprint } from "./footprint.ts";

const fileRole = Effect.fnUntraced(function* ({ snapshot, runtime, policy }: View, path: string) {
  const [override] = explicitRoles(policy.config?.roles)(path);
  if (override) return override;
  const patterns = yield* readGeneratedPatterns(snapshot, {
    get: (query, input) => Effect.map(runtime.run(query, input), (trace) => trace.value),
  });
  const { value: entry } = yield* runtime.run(snapshot.file, path);
  let text = "";
  if (entry && entry.mode !== "symlink")
    text = new TextDecoder().decode(yield* snapshot.bytes(entry.hash));
  return classifyFileRole(path, text, ["**/generated/**", "**/__generated__/**", ...patterns]);
});

function invalidName(path: string, owner: PackageNode | null) {
  const relative = owner && owner.root !== "." ? path.slice(owner.root.length + 1) : path;
  return (
    /^src\/(?:.*\/)?(?:utils|common|shared|types)\//u.test(relative) ||
    path.split("/").some((part) => !part.trim())
  );
}

function location(view: View, path: string, owner: PackageNode | null, role: FileRole) {
  const module = moduleAt(view.policy.topology, path);
  const scope = ownership(module, owner, role);
  const { hazards, undeclared } = hazardStatus(view.policy, path);
  const invalid = invalidName(path, owner);
  const misplaced = invalid || module?.declared === false || undeclared;
  const known = scope.owner === null ? null : true;
  return {
    ...scope,
    generated: role === "generated",
    name_conforms: invalid ? false : known,
    placement_conforms: misplaced ? false : known,
    hazards,
  };
}

const describe = Effect.fn("tenet.guide.describe")(function* (
  project: Project,
  view: View,
  path: string,
  last: Sealed | null,
) {
  const { runtime, graph } = view;
  const current = currentProject(project, view);
  const [{ value: pkg }, { value: facts }, { value: reverse }, policy] = yield* Effect.all(
    [
      runtime.run(graph.owner, path),
      runtime.run(graph.facts, path),
      runtime.run(graph.reverse, path),
      obligations(current, path),
    ],
    { concurrency: 4 },
  );
  const owner = pkg.gaps.length ? null : pkg.value;
  const inspected = view === project.head ? current : currentProject(project, project.head);
  return {
    path,
    ...location(view, path, owner, yield* fileRole(view, path)),
    example: yield* example(inspected, policy.contracts, owner, last),
    requirements: policy.requirements,
    effects: sorted(facts.value?.effects ?? []),
    verification: sorted([
      ...policy.verification,
      ...pkg.gaps.map((gap) => "Incomplete ownership: " + gap),
      ...facts.gaps.map((gap) => "Incomplete effects: " + gap),
      ...reverse.gaps.map((gap) => "Incomplete edit footprint: " + gap),
    ]),
    edit_footprint: footprint(view, path, owner, policy.contracts, reverse.value),
  };
});

export const guideStatus = Effect.fn("tenet.guide.placement")(
  function* (project: Project, path: string, last: Sealed | null) {
    const normalized = yield* project.head.snapshot.file.input(path);
    const { view, hypothetical } = yield* Effect.acquireRelease(
      placement(project, normalized),
      (result) => (result.hypothetical ? result.view.runtime.close() : Effect.void),
    );
    const mode: "hypothetical" | "guide" = hypothetical ? "hypothetical" : "guide";
    return { mode, guide: yield* describe(project, view, normalized, last) };
  },
  Effect.scoped,
  Effect.mapError(readError),
);
