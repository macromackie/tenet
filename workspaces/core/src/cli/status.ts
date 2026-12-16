import { Effect } from "effect";
import { health, placement } from "../contracts/index.ts";
import { StatusReport, decode } from "../check/index.ts";
import { workingTree } from "./working-tree.ts";
export const status = Effect.fn("tenet.cli.status")(function* (
  root: string,
  path: string | null,
  human: boolean,
) {
  const { head, latest, fresh, examples, issue } = yield* workingTree(root);
  const guide = path ? yield* placement(head, path, examples) : null;
  const standards = head.policy.config?.pack.use ?? [];
  const next = [];
  if (issue) {
    next.push(issue);
  } else {
    if (!standards.length) next.push("Preview standards with tenet sync --dry-run.");
    if (!fresh) next.push("Run tenet check to review current changes.");
    else next.push("Inspect the latest result with tenet ask " + latest + ".");
  }
  const report = yield* decode(StatusReport, {
    schema: "tenet.status/3",
    snapshot: head.snapshot.id,
    latest,
    fresh,
    guide,
    health: health(head.policy, head.snapshot.glob("**/*")),
    standards,
    next,
    exit: 0,
  });
  const generated = yield* generatedFiles(head, human && guide ? guide.footprint : []);
  return { report, generated };
});
const generatedFiles = Effect.fnUntraced(function* (
  head: import("../contracts/index.ts").View,
  files: readonly string[],
) {
  const generated = new Set<string>();
  for (const file of files) {
    if (/(^|\/)\.contracts\//u.test(file)) continue;
    if ((yield* head.graph.role(file)).value.role === "generated") generated.add(file);
  }
  return generated;
});
