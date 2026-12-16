import { Effect } from "effect";
import { posix } from "node:path";
import type { View, Project, PlanClaim, Subject, Argv } from "../contracts/index.ts";
import { fingerprint } from "../snapshot/index.ts";
import { checker } from "./declared.ts";
import { invalid, toolsError } from "./errors.ts";

export const containment = "universal@1#hazard-containment";
const roles: readonly ("containment" | "failure")[] = ["containment", "failure"];

export function* focused(policy: View) {
  for (const h of policy.policy.config?.hazard ?? []) {
    if (!h.tests) continue;
    for (const role of roles) {
      const subject: Subject = {
        id: h.id + "/" + role,
        path: h.entry,
        target: h.path,
        role: "hazard",
        symbol: null,
        gap: null,
        ratchet: null,
      };
      yield { subject, command: h.tests[role] };
    }
  }
}
const dependencies = Effect.fnUntraced(function* (view: View, command: Argv) {
  const script = command[1];
  if (!script) return yield* invalid("Missing hazard checker");
  const paths = new Set([posix.normalize(script)]);
  for (const path of paths) {
    const entry = view.snapshot.file(path);
    if (!entry || entry.mode === "symlink") return yield* invalid("Missing hazard helper " + path);
    const imports = yield* view.graph.imports(path);
    if (imports.gaps.some((g) => !g.startsWith("Global script scope")))
      return yield* invalid("Unresolved hazard helper " + path);
    for (const edge of imports.value) if (!edge.external && edge.to) paths.add(edge.to);
  }
  const files = [...paths].sort();
  const implementation = fingerprint([
    "checker/2",
    files.map((path) => ({ path, entry: view.snapshot.file(path) })),
  ]);
  return { files, implementation };
});
export const hazardInvocation = Effect.fnUntraced(function* (
  project: Project,
  claim: PlanClaim,
  subject: Subject,
  command: Argv,
) {
  const policy = claim.cell.startsWith("base/") ? project.base : project.head;
  const code = claim.cell.endsWith("/head") ? project.head : project.base;
  const prior = [...focused(project.base)].find((t) => t.subject.id === subject.id);
  if (!prior || JSON.stringify(prior.command) !== JSON.stringify(command))
    return yield* invalid(
      `Unapproved hazard command ${subject.id}. A branch cannot approve its own executable tests. ` +
        "Have the exact [hazard.tests] command reviewed and merged into the comparison base first.",
    );
  const inputs = yield* dependencies(policy, command);
  if ((yield* dependencies(project.base, command)).implementation !== inputs.implementation)
    return yield* invalid("Unapproved hazard helper");
  return yield* checker(policy, code.snapshot, { ...inputs, kind: "declared", command, cwd: "." });
}, Effect.mapError(toolsError));
