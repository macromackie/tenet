import { expect } from "bun:test";
import { Effect, Tracer } from "effect";
import { type Rule } from "../../src/contracts/index.ts";
import { diagnostic } from "../../src/graph/index.ts";
import { checks } from "../../src/tools/catalog.ts";
import { Inspection } from "../../src/tools/inspection.ts";
import { comparison } from "../../src/tools/regressions.ts";
import { connect } from "../../src/cli/analysis-client.ts";
import { frozen } from "../../src/cli/analysis-protocol.ts";
import { hashBytes } from "../../src/snapshot/index.ts";
import { defaults } from "../../src/tools/index.ts";
import { committed, effectTest, functionBody, write } from "../fixture.ts";
import { config, inventory, open, target } from "./probe.ts";

effectTest(
  "consecutive remote adapters read the authenticated comparison after the checkout changes",
  function* () {
    const root = yield* committed({
      "tenet.toml": config("universal@1"),
      "a.ts": functionBody(301),
    });
    const input = yield* inventory(root);
    const { project, plan } = input;
    const probes = yield* open(input);
    const child = yield* connect({
      init: {
        type: "init",
        root,
        ...frozen(project),
        plan,
        fresh: true,
        limits: defaults,
        deadlineMs: Date.now() + 15000,
      },
    });
    for (const rule of ["file-ceiling", "function-ceiling"]) {
      const id = target(probes, "universal@1#" + rule);
      const expected = yield* probes.await(id);
      const reply = yield* child.rpc({ type: "runProbe", target: id, prior: [] });
      if (reply.type !== "probeResult") throw Error("Missing worker receipt");
      expect(hashBytes(reply.receiptBytes)).toBe(expected.object);
      write(root, "a.ts", functionBody(10));
    }
  },
);

const item = {
  id: "a.ts",
  path: "a.ts",
  target: "a.ts",
  role: "production",
  gap: null,
  ratchet: null,
  symbol: null,
};

effectTest(
  "embedded rules share frozen comparison facts but keep untyped gaps transient",
  function* () {
    const { project } = yield* inventory(
      yield* committed({
        "tenet.toml": config("universal@1"),
        "a.ts": "export const a = 1;",
      }),
    );
    const first = checks.get("universal@1#file-ceiling");
    const second = checks.get("universal@1#function-ceiling");
    if (!first || !second) throw Error("Missing rules");
    const facts = (rule: Rule) =>
      comparison({
        project,
        scope: "all",
        cell: "head/head",
        local: true,
        paired: false,
        subjects: [item],
        rule,
      });
    let reads = 0;
    const tracer = Tracer.make({
      span(options) {
        if (options.name === "tenet.tools.comparisonFacts") reads++;
        return Tracer.nativeTracer.span(options);
      },
    });
    yield* Effect.all([facts(first.rule), facts(second.rule)], { concurrency: 2 }).pipe(
      Effect.withTracer(tracer),
    );
    expect(reads).toBe(1);
    const check = new Inspection(project.head, item, second.rule, []);
    const issue = {
      kind: "dynamic_import" as const,
      path: item.path,
      line: 1,
      column: 1,
      id: hashBytes(new Uint8Array()),
      detail: "dynamic path",
    };
    check.resolved({ value: [], gaps: [diagnostic(issue)], issues: [issue], warnings: [] }, true);
    expect(check.disposition()).toBe("deterministic-limitation");
    check.resolved({ value: [], gaps: ["Missing input"], issues: [], warnings: [] }, false);
    expect(check.disposition()).toBe("missing-prerequisite");
  },
);
