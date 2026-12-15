import { Effect } from "effect";
import { CliIO, CliIoError } from "./io.ts";
import { workingTree } from "./working-tree.ts";
import * as C from "../contracts/index.ts";
import * as E from "../evidence/index.ts";
import { buildRoadmap } from "../guide/index.ts";
import * as mechanical from "../mechanical/index.ts";
import { analyzers, selectStandards } from "../packs/index.ts";
import { advisories } from "./advice.ts";
import type { Format } from "./definitions.ts";
import { progress } from "./render/jsonl.ts";
import { report } from "./report.ts";

const ordered = Effect.fn("tenet.cli.roadmap")(function* (
  view: C.View,
  inventory: C.Inventory,
  results: readonly E.ObligationAssessment[],
  end: E.End,
) {
  const run = "preview-" + inventory.snapshot.slice(3);
  const timing = { total_ms: 0 };
  const sealed = yield* E.seal(run, inventory, results, timing, end, 0, view.policy);
  const advice = (yield* Effect.forEach(results, advisories)).flat();
  const roadmap = yield* buildRoadmap(view, sealed.report.findings, advice);
  const remaining = new Set(sealed.report.findings);
  for (const step of roadmap.steps) {
    for (const finding of step.findings) {
      if (!remaining.delete(finding))
        return yield* new CliIoError({ message: "Duplicate preview finding" });
    }
  }
  if (remaining.size) return yield* new CliIoError({ message: "Missing preview findings" });
  return { ...sealed, roadmap };
});

const previewInventory = Effect.fnUntraced(function* (project: C.Project) {
  const inventory = yield* C.compile(project, "all", "reshape");
  if (!project.head.policy.topology) return inventory;
  const mechanical = yield* C.compile(project, "all", "mechanical");
  const boundaries = mechanical.items.filter((item) => item.clause === "universal@1#module-dag");
  return { ...inventory, items: [...inventory.items, ...boundaries] };
});

export const reshape = Effect.fnUntraced(function* (
  format: Format,
  limits: mechanical.Job["limits"],
) {
  const io = yield* CliIO;
  const project = yield* workingTree(yield* io.cwd);
  const policy = yield* C.reshapePolicy(project.head.policy, yield* selectStandards(project.head));
  const head = { ...project.head, policy };
  const current = { ...project, head, base: head };
  const inventory = yield* previewInventory(current);
  const { results, end } = yield* mechanical.execute({
    project: current,
    inventory,
    analyzers,
    limits,
    emit: () => Effect.void,
  });
  const sealed = yield* ordered(head, inventory, results, end);
  if (format === "jsonl") {
    for (const result of results) {
      yield* io.out(progress(sealed.report.run, E.assessmentProgress(result)));
    }
  }
  return yield* report(sealed, format);
});
