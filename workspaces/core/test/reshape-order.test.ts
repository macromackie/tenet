import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { makeJsonlTracerLayer, type SpanRecord } from "../src/kernel/index.ts";
import { openPreview, reshapeClause, ReshapeAction, type View } from "../src/contracts/index.ts";
import { semanticDigest, type Finding } from "../src/evidence/index.ts";
import { buildRoadmap, validateRoadmap, type Advisory } from "../src/guide/index.ts";

const leaf = "src/shared/leaf.ts";
const a = "src/mid/a.ts";
const b = "src/mid/b.ts";
const top = "src/app.ts";

const fixture = Effect.gen(function* () {
  const root = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "tenet-reshape-"))),
    (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
  );
  const overlay = [
    { path: top, text: 'import "./mid/b"; import "./missing";' },
    { path: a, text: 'import "./b"; import "../shared/leaf";' },
    { path: b, text: 'import "./a";' },
    { path: leaf, text: "export const leaf = 1;" },
  ];
  const project = yield* openPreview({ root, overlay }, []);
  return project.head;
});

function scenario(name: string, run: (view: View) => Effect.fn.Return<void, unknown>) {
  const program = Effect.gen(function* () {
    yield* run(yield* fixture);
  });
  test(name, () => Effect.runPromise(Effect.scoped(program)));
}

function finding(
  path: string,
  action: ReshapeAction | "hazard-containment",
  observed: string = action,
): Finding {
  const clause =
    action === "hazard-containment" ? "universal@1#hazard-containment" : reshapeClause(action);
  return {
    path,
    clause,
    id: "F1",
    fingerprint: semanticDigest([clause, path]),
    line: 1,
    column: 1,
    severity: "error",
    message: observed,
    observed,
    expected: "Respect module boundaries.",
    consequence: "The change affects unrelated modules.",
    guidance: "Keep each responsibility with its owner.",
    evidence: [semanticDigest("proof")],
    by: "embedded:" + clause,
    ask: "R1/F1",
  };
}

const example: Advisory = {
  kind: "example",
  subject: top,
  summary: "Nominate src/app.ts as a canonical example.",
  detail: "The entry point demonstrates how to call the public API.",
};

const graduation: Advisory = {
  kind: "graduation",
  subject: leaf,
  summary: "Consider a mechanical rule for repeated boundary violations.",
  detail: `Flag direct imports of ${leaf} as in ${a}. Exclude type imports. Test a direct import and a call through the public entry.`,
};

scenario(
  "structural fixes follow dependencies, then phase and subject, before advice",
  function* (view) {
    const findings = [
      finding(top, "ceiling", "482 lines exceed the 300-line file ceiling"),
      finding(b, "hazard"),
      finding(a, "hazard"),
      finding(b, "ceiling"),
      finding(a, "cycle"),
      finding(leaf, "hazard"),
      finding("src/shared/", "orphan"),
      finding(a, "cycle"),
      finding(b, "hazard-containment", "A second diagnostic for the same operation"),
    ];
    const advice = [graduation, example, example];
    const roadmap = yield* buildRoadmap(view, findings, advice);
    const remaining = new Set(findings);
    for (const step of roadmap.steps) {
      for (const item of step.findings) expect(remaining.delete(item)).toBe(true);
    }
    expect(remaining.size).toBe(0);
    expect(roadmap.snapshot).toBe(view.snapshot.id);
    expect(
      roadmap.steps.map(({ order, kind, subject, dependencyRank, advisory }) => [
        order,
        kind,
        subject,
        dependencyRank,
        advisory,
      ]),
    ).toEqual([
      [1, "orphan", "src/shared/", 0, false],
      [2, "hazard", leaf, 0, false],
      [3, "cycle", a, 1, false],
      [4, "ceiling", b, 1, false],
      [5, "hazard", a, 1, false],
      [6, "hazard", b, 1, false],
      [7, "hazard", b, 1, false],
      [8, "ceiling", top, 2, false],
      [9, "example", top, 2, true],
      [10, "graduation", leaf, 0, true],
    ]);
    expect(roadmap.steps[2]?.summary).toContain(b);
    expect(roadmap.steps[7]?.summary).toContain("482 lines");
    expect(roadmap.steps.at(-1)).toMatchObject(graduation);
    expect(yield* buildRoadmap(view, findings.toReversed(), advice.toReversed())).toEqual(roadmap);
  },
);

scenario(
  "missing graph information remains visible even when there are no steps",
  function* (view) {
    const { value } = yield* view.runtime.run(view.graph.orderedComponents, ".");
    expect(value.gaps.join()).toContain("missing");
    const roadmap = yield* buildRoadmap(view, []);
    expect(roadmap.gaps).toEqual(value.gaps);
    expect(roadmap.steps).toEqual([]);
  },
);

scenario(
  "same-path symbols, mechanisms and invalid nominations keep their own steps",
  function* (view) {
    const first = finding(top, "ceiling", "first exceeds the 50-line function ceiling at 59 lines");
    const second = {
      ...first,
      id: "F2",
      line: 60,
      fingerprint: semanticDigest("second"),
      observed: first.observed.replace("first", "second"),
    };
    const invalid = { ...finding(top, "example"), id: "F3" };
    const other = { ...graduation, summary: "Consider a separate rule for network calls." };
    const { steps } = yield* buildRoadmap(
      view,
      [first, second, invalid],
      [example, graduation, other],
    );
    expect(steps.filter((s) => !s.advisory).map((s) => s.summary)).toEqual([
      expect.stringContaining("line 1 "),
      expect.stringContaining("line 60 "),
      expect.stringContaining(top),
    ]);
    expect(steps.filter((s) => s.advisory).map((s) => s.summary)).toEqual(
      expect.arrayContaining([example.summary, graduation.summary, other.summary]),
    );
  },
);

scenario("all contract actions survive roadmap encoding and tracing", function* (view) {
  const findings = ReshapeAction.literals.map((kind) => finding(top, kind));
  const spans: SpanRecord[] = [];
  const tracer = makeJsonlTracerLayer((span) => spans.push(span));
  const roadmap = yield* buildRoadmap(view, findings.toReversed()).pipe(Effect.provide(tracer));
  expect(roadmap.steps.map((step) => step.kind)).toEqual([...ReshapeAction.literals]);
  expect(yield* validateRoadmap(roadmap)).toEqual(roadmap);
  expect(spans).toContainEqual(
    expect.objectContaining({ name: "tenet.guide.buildRoadmap", status: "ok" }),
  );
});

scenario("invalid roadmap steps cannot hide findings or change ordering", function* (view) {
  const roadmap = yield* buildRoadmap(view, [finding(top, "hazard")]);
  const [step] = roadmap.steps;
  for (const patch of [
    { order: 2 },
    { kind: "unknown" },
    { dependencyRank: -1 },
    { advisory: true },
    { findings: [{}] },
    { operations: [{ kind: "network", line: 0 }] },
    { extra: true },
  ]) {
    const invalid = { ...roadmap, steps: [{ ...step, ...patch }] };
    const error = yield* Effect.flip(validateRoadmap(invalid));
    expect(error._tag).toBe("GuideValidationError");
  }
});

scenario("a closed graph fails the roadmap instead of reporting an empty plan", function* (view) {
  yield* view.runtime.close();
  const error = yield* Effect.flip(buildRoadmap(view, []));
  expect(error._tag).toBe("GuideReadError");
  expect(error.cause).toMatchObject({ _tag: "QueryClosedError" });
});
