import { Effect } from "effect";
import { CliIO, CliIoError } from "./io.ts";
import { isDeepStrictEqual } from "node:util";
import * as C from "../contracts/index.ts";
import * as E from "../evidence/index.ts";
import { buildRoadmap, type RoadmapStep } from "../guide/index.ts";
import * as mechanical from "../mechanical/index.ts";
import { analyzers, selectStandards, standards } from "../packs/index.ts";
import { advisories } from "./advice.ts";
import type { Format } from "./definitions.ts";
import { progress } from "./render/jsonl.ts";
import { report } from "./report.ts";

function advisory(step: RoadmapStep, scan: C.Obligation, assessment: E.ObligationAssessment) {
  const { cell, clause, requirement, binding } = scan;
  // The check/1 schema uses string subjects, including for structured component membership.
  const subject = JSON.stringify(step);
  const identity = { cell, clause, subject, scope: "advice" };
  const id = E.semanticDigest(identity);
  const obligation = { ...identity, id, requirement, binding, target: step.subject };
  const deps = "proof" in assessment ? [assessment.proof.trace.root] : [];
  const support = { subject, source: scan.id, step };
  const value = { id, support, failures: [], gap: null };
  const input = { id, requirement, source: scan.id };
  const key = { name: "cli.advice", version: 1, input };
  const trace = { value, root: { key, hash: E.semanticDigest(value) }, deps, reused: false };
  const proof = { obligation, verifier: "embedded:" + clause, trace };
  const result: E.ObligationAssessment = { id, outcome: "holds", proof };
  return { obligation, result };
}

const preserve = Effect.fnUntraced(function* (before: E.CheckReport, after: E.CheckReport) {
  const scans = after.obligations.slice(0, before.obligations.length);
  if (
    !isDeepStrictEqual(before.obligations, scans) ||
    !isDeepStrictEqual(before.findings, after.findings)
  )
    return yield* new CliIoError({ message: "Roadmap changed the scan results" });
});

const ordered = Effect.fn("tenet.cli.roadmap")(function* (
  view: C.View,
  inventory: C.Inventory,
  results: readonly E.ObligationAssessment[],
  end: E.End,
) {
  const run = "preview-" + inventory.snapshot.slice(3);
  const timing = { total_ms: 0 };
  const raw = yield* E.seal(run, inventory, results, timing, end);
  const advice = (yield* Effect.forEach(results, advisories)).flat();
  const roadmap = yield* buildRoadmap(view, raw.report.findings, advice);
  const remaining = new Set(raw.report.findings);
  const items = [...inventory.items];
  const assessments = [...results];
  const scans = new Map<string, C.Obligation>(items.map((item) => [item.id, item]));
  const checked = new Map<string, E.ObligationAssessment>(
    results.map((result) => [result.id, result]),
  );
  for (const step of roadmap.steps) {
    if (!step.advisory) {
      for (const finding of step.findings) {
        if (!remaining.delete(finding))
          return yield* new CliIoError({ message: "Duplicate preview finding" });
      }
      continue;
    }
    const scan = scans.get(step.source ?? "");
    const source = checked.get(step.source ?? "");
    if (!scan || !source) return yield* new CliIoError({ message: "Missing preview scan" });
    const { obligation, result } = advisory(step, scan, source);
    items.push(obligation);
    assessments.push(result);
  }
  if (remaining.size) return yield* new CliIoError({ message: "Missing preview findings" });
  const sealed = yield* E.seal(
    run,
    { ...inventory, items },
    assessments,
    timing,
    end,
    0,
    view.policy,
  );
  yield* preserve(raw.report, sealed.report);
  return { sealed: { ...sealed, roadmap }, assessments };
});

export const reshape = Effect.fnUntraced(function* (
  format: Format,
  limits: mechanical.Job["limits"],
) {
  const io = yield* CliIO;
  const project = yield* C.openPreview({ root: yield* io.cwd, overlay: [] }, standards);
  const policy = yield* C.reshapePolicy(project.head.policy, yield* selectStandards(project.head));
  const head = { ...project.head, policy };
  const current = { ...project, head, base: head };
  const inventory = yield* C.compile(current, "all", "reshape");
  const { results, end } = yield* mechanical.execute({
    project: current,
    inventory,
    analyzers,
    limits,
    emit: () => Effect.void,
  });
  const { sealed, assessments } = yield* ordered(head, inventory, results, end);
  if (format === "jsonl") {
    for (const result of assessments) {
      yield* io.out(progress(sealed.report.run, E.assessmentProgress(result)));
    }
  }
  return yield* report(sealed, format);
});
