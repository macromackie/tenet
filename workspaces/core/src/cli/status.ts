import { Effect } from "effect";
import { health, placement, trendReport } from "../contracts/index.ts";
import { StatusReport, decode } from "../check/index.ts";
import { workingTree } from "./working-tree.ts";
export const status = Effect.fn("tenet.cli.status")(function* (
  root: string,
  path: string | null,
  human: boolean,
) {
  const { project, head, latest, fresh, evidence } = yield* workingTree(root, path);
  const guide = path ? yield* placement(head, path, evidence) : null;
  const standards = head.policy.config?.pack.use ?? [];
  const next = [];
  if (!standards.length) next.push("Preview standards with tenet sync --dry-run.");
  if (!fresh) next.push("Run tenet check to review current changes.");
  else next.push("Inspect the latest result with tenet ask " + latest + ".");
  const details = guide
    ? {
        health: {
          languages: [],
          scopes: [],
          unmatched_includes: [],
          ineffective_exclusions: [],
          empty_scopes: [],
        },
      }
    : { health: yield* health(head), testTrends: yield* trendReport(project) };
  const report = yield* decode(StatusReport, {
    schema: "tenet.status/3",
    snapshot: head.snapshot.id,
    latest,
    fresh,
    guide,
    ...details,
    standards,
    next,
    exit: 0,
  });
  const generated =
    human && guide ? yield* generatedFiles(head, guide.footprint) : new Set<string>();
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
