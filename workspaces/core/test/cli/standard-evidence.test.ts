import { expect } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { Effect, Layer, Tracer } from "effect";
import { AnalysisEngine, standardEvidence } from "../../src/check/index.ts";
import { isolatedAnalysisLayer } from "../../src/cli/analysis-client.ts";
import { defaults, ProbeService } from "../../src/tools/index.ts";
import { committed, effectTest, write } from "../fixture.ts";
import { config, inventory, memory } from "../tools/probe.ts";

const setup = Effect.fnUntraced(function* () {
  const root = yield* committed({
    "tenet.toml": config("universal@3"),
    "mail.ts": "export const send = 1;",
    "mail.test.ts": 'import {test,expect} from "bun:test";test("delivery",()=>expect(1).toBe(1));',
  });
  rmSync(join(root, "mail.test.ts"));
  const { project, plan } = yield* inventory(root, "changed");
  const claim = plan.claims.find((c) => c.clause === "universal@3#durable-tests");
  if (!claim) return yield* Effect.die("Missing durable-tests claim");
  const side = claim.cell.startsWith("base/") ? "base" : "head";
  const layer = yield* Layer.build(isolatedAnalysisLayer(root, {}));
  const service = yield* Effect.provide(ProbeService, layer);
  const engine = yield* Effect.provide(AnalysisEngine, layer);
  const local = standardEvidence(project, claim, side);
  const read = Effect.provide(local, layer);
  const open = (fresh: boolean) => service.open(project, plan, memory().store, fresh, defaults);
  const warm = () => engine.prewarmClaims({ project, plan, openClaims: [claim.id] });
  return { root, open, warm, local, read };
});

effectTest(
  "policy reads and validation share frozen child evidence without host traversal",
  function* () {
    const { open, warm, read, local } = yield* setup();
    const host: string[] = [];
    const tracer = Tracer.make({
      span(options) {
        host.push(options.name);
        return Tracer.nativeTracer.span(options);
      },
    });
    for (const fresh of [false, true]) {
      yield* open(fresh);
      const [, first] = yield* Effect.all([warm(), read], { concurrency: 2 }).pipe(
        Effect.withTracer(tracer),
      );
      expect(first?.context).toContain("mail.test.ts:1");
      expect(Object.isFrozen(first)).toBeTrue();
      expect(yield* read.pipe(Effect.withTracer(tracer))).toBe(first);
      expect(host).not.toContain("tenet.check.curation");
      expect(first).toEqual(yield* local);
    }
  },
);

effectTest(
  "child snapshot drift leaves policy evidence bound to the original host snapshot",
  function* () {
    const { root, open, read, local } = yield* setup();
    yield* open(false);
    write(root, "mail.test.ts", "export {}");
    const evidence = yield* read;
    expect(evidence?.deleted).toContain("mail.test.ts");
    expect(evidence).toEqual(yield* local);
  },
);
