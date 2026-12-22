import { expect } from "bun:test";
import { Effect, Latch, Layer, Tracer } from "effect";
import { defaults, SandboxLive, SandboxService } from "../../src/sandbox/index.ts";
import { ProbeLive, ProbeService, withProbeInventory } from "../../src/tools/index.ts";
import { effectTest, fixture, write } from "../fixture.ts";
import { compilerProjects, inventory, memory, open } from "./probe.ts";

const script = "#!/bin/sh\nexit 0\n";
const files = {
  ...compilerProjects(5),
  ".gitignore": "node_modules/\n",
  "node_modules/helper": "original",
  "node_modules/.bin/tsc": script,
  "node_modules/.bin/oxfmt": script,
  "node_modules/.bin/oxlint": script,
};

effectTest(
  "independent binary hashes overlap physical prewarm and inventory reuses their identities",
  function* () {
    const { project, plan } = yield* inventory(yield* fixture(files));
    const sandbox = yield* Effect.provide(SandboxService, yield* Layer.build(SandboxLive));
    const physical = yield* Latch.make();
    const hashing = yield* Latch.make();
    const spans: Tracer.Span[] = [];
    const tracer = Tracer.make({
      span(options) {
        const span = Tracer.nativeTracer.span(options);
        if (span.name === "tenet.sandbox.binaries") {
          spans.push(span);
          if (spans.length === 3) hashing.openUnsafe();
        }
        return span;
      },
    });
    const layer = Layer.succeed(SandboxService, {
      ...sandbox,
      prewarm: (...args) =>
        Effect.andThen(physical.open, hashing.await).pipe(
          Effect.andThen(sandbox.prewarm?.(...args) ?? Effect.void),
        ),
      prewarmBinary: (...args) =>
        Effect.andThen(physical.await, sandbox.prewarmBinary?.(...args) ?? Effect.void),
    });
    const context = yield* Layer.build(ProbeLive.pipe(Layer.provide(layer)));
    const service = yield* Effect.provide(ProbeService, context);
    if (!service.prewarm) throw Error("Missing prewarm");
    const task = service
      .prewarm(project, false, defaults)
      .pipe(Effect.andThen(service.open(project, plan, memory().store, false, defaults)));
    const probes = yield* withProbeInventory(project, false, task).pipe(
      Effect.withTracer(tracer),
      Effect.timeout(5000),
    );
    expect(probes.menu.targets.slice(0, 4).map((t) => t.tool)).toEqual(Array(4).fill("tsc"));
    expect(spans).toHaveLength(3);
    const [first, second] = spans;
    if (!first || !second || first.status._tag !== "Ended") throw Error("Missing binary spans");
    expect(second.status.startTime).toBeLessThan(first.status.endTime);
  },
);

effectTest(
  "concurrent compilers share a generation and publication catches an edit after execution",
  function* () {
    const root = yield* fixture(files);
    let walks = 0;
    const tracer = Tracer.make({
      span(options) {
        if (options.name === "tenet.sandbox.physicalValidation") walks++;
        return Tracer.nativeTracer.span(options);
      },
    });
    yield* Effect.gen(function* () {
      const probes = yield* open(yield* inventory(root), SandboxLive);
      const ids = probes.menu.targets.filter((t) => t.tool === "tsc").map((t) => t.id);
      const results = yield* Effect.forEach(ids, (id) => probes.await(id), { concurrency: 5 });
      expect(results.map((r) => r.receipt.result)).toEqual(Array(5).fill("pass"));
      expect(walks).toBe(1);
      if (!probes.fence || !ids[0]) throw Error("Missing fence");
      yield* probes.fence(ids);
      expect(walks).toBe(2);
      write(root, "node_modules/helper", "mutation");
      expect((yield* Effect.flip(probes.fence(ids))).message).toContain("node_modules/helper");
      expect(yield* Effect.isFailure(probes.peek(ids[0]))).toBeTrue();
    }).pipe(Effect.withTracer(tracer));
  },
);

effectTest("changing a package while a compiler runs prevents publication", function* () {
  const root = yield* fixture(files);
  let changed = false;
  const tracer = Tracer.make({
    span(options) {
      if (options.name === "tenet.sandbox.execute") {
        write(root, "node_modules/helper", "changed");
        changed = true;
      }
      return Tracer.nativeTracer.span(options);
    },
  });
  const probes = yield* open(yield* inventory(root), SandboxLive);
  const compiler = probes.menu.targets.find((t) => t.tool === "tsc");
  if (!compiler || !probes.fence) throw Error("Missing compiler");
  yield* probes.await(compiler.id).pipe(Effect.withTracer(tracer));
  expect(changed).toBeTrue();
  expect(yield* Effect.isFailure(probes.fence([compiler.id]))).toBeTrue();
});
