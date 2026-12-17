import { Effect } from "effect";
import { DerivedSummaryStore } from "../snapshot/index.ts";
import { type Guide, type View, health, placement, trendReport } from "../contracts/index.ts";
import { type HistoryReader, StatusReport, decode } from "../check/index.ts";
import { history } from "./repository.ts";
import { workingTree } from "./working-tree.ts";
export const status = Effect.fn("tenet.cli.status")(function* (
  root: string,
  path: string | null,
  human: boolean,
) {
  const store = yield* history(root);
  const work = inspect(root, path, human, store);
  if (!store) return yield* work;
  return yield* work.pipe(Effect.provideService(DerivedSummaryStore, store.summaries));
});

const inspect = Effect.fnUntraced(function* (
  root: string,
  path: string | null,
  human: boolean,
  store: HistoryReader | null,
) {
  const { project, head, latest, fresh, evidence, rubric } = yield* workingTree(root, path, store);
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
    ...(rubric ? { rubric } : {}),
    snapshot: head.snapshot.id,
    latest,
    fresh,
    guide,
    ...details,
    standards,
    next,
    exit: 0,
  });
  const generated = yield* generatedFiles(head, human ? guide : null);
  return { report, generated };
});
const generatedFiles = Effect.fnUntraced(function* (head: View, guide: Guide | null) {
  const generated = new Set<string>();
  for (const file of guide?.footprint ?? []) {
    if (/(^|\/)\.contracts\//u.test(file)) continue;
    if ((yield* head.graph.role(file)).value.role === "generated") generated.add(file);
  }
  return generated;
});
