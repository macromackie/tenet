import { Effect } from "effect";
import { inspectProject } from "../contracts/index.ts";
import { standards } from "../tools/index.ts";
import { history } from "./repository.ts";
export const workingTree = Effect.fn("tenet.cli.workingTree")(function* (root: string) {
  const project = yield* inspectProject({ root, base: null }, standards);
  const store = yield* history(root);
  const latest = store ? yield* store.latest() : null;
  const { head, issue } = project;
  if (issue) return { head, latest, fresh: false, examples: [], issue: issue.message };
  const archive = latest && store ? yield* store.read(latest) : null;
  const r = archive?.report;
  const fresh = current(project, r);
  const verified =
    fresh &&
    r?.rows.some(
      (row) =>
        row.id === "universal@1#canonical-examples" &&
        row.complete &&
        ["pass", "unchanged"].includes(row.state),
    );
  const examples = verified ? head.policy.contracts.flatMap((c) => c.example ?? []) : [];
  return { head, latest, fresh, examples, issue: null };
});

function current(
  project: import("../contracts/index.ts").Project,
  r?: import("../check/index.ts").CheckReport,
) {
  const { seed, head } = project;
  const fresh =
    !!r &&
    !r.stale &&
    r.head === head.snapshot.id &&
    r.headSha === project.revision.headSha &&
    r.seed === (seed?.snapshot.id ?? null) &&
    r.policy.head === head.policy.digest;
  return fresh;
}
