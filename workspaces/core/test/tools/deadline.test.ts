import { expect } from "bun:test";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Deferred, Effect } from "effect";
import { TestClock } from "effect/testing";
import { ProbeDeadline } from "../../src/tools/index.ts";
import { SandboxDeadlineError } from "../../src/sandbox/index.ts";
import {
  capture,
  config,
  fake,
  fixture,
  inventory,
  open,
  output,
  scenario,
  target,
} from "./probe.ts";

scenario("a queued fifth compiler expires before the four active sandboxes release", function* () {
  const files: Record<string, string> = { "tenet.toml": config("typescript@1") };
  for (let i = 0; i < 5; i++) {
    files[i + "/tsconfig.json"] = "{}";
    files[i + "/a.ts"] = "export {}";
  }
  const stage = yield* fixture({});
  const full = yield* Deferred.make<void>();
  const release = yield* Deferred.make<void>();
  const sandbox = fake(({ cwd }) =>
    Effect.gen(function* () {
      mkdirSync(join(stage, cwd));
      if (readdirSync(stage).length === 4) yield* Deferred.succeed(full, undefined);
      yield* Deferred.await(release);
      return output();
    }),
  );
  const probes = yield* open(yield* inventory(yield* fixture(files)), sandbox);
  const compilers = probes.menu.targets.filter((t) => t.tool === "tsc");
  const fifth = compilers[4];
  if (!fifth) throw new Error("Missing fifth compiler");
  yield* Effect.gen(function* () {
    for (const t of compilers.slice(0, 4)) yield* probes.start(t.id);
    yield* Deferred.await(full);
    expect((yield* probes.start(fifth.id)).state).toBe("running");
    yield* TestClock.adjust(100);
    const queued = yield* probes.peek(fifth.id);
    const late = yield* probes.await(target(probes, "oxlint"));
    expect(late.receipt.gaps).toEqual(["Probe deadline expired"]);
    yield* Deferred.succeed(release, undefined);
    yield* probes.drain();
    expect(readdirSync(stage)).toHaveLength(4);
    expect(queued).toMatchObject({
      state: "settled",
      receipt: { gaps: ["Probe deadline expired"], exit: null },
    });
  }).pipe(Effect.provideService(ProbeDeadline, 100), Effect.provide(TestClock.layer()));
});

scenario("a deadline during execution preserves a complete compiler diagnostic", function* () {
  const view = yield* inventory(
    yield* fixture({
      "tenet.toml": config("typescript@1"),
      "tsconfig.json": "{}",
      "a.ts": "export {}",
    }),
  );
  const stdout = capture("a.ts(1,1): error TS1000: Invalid type.\n");
  const failure = new SandboxDeadlineError({ output: { stdout, stderr: capture("") } });
  const probes = yield* open(
    view,
    fake(() => Effect.fail(failure)),
  );
  const { receipt } = yield* probes.await(target(probes, "tsc"));
  expect(receipt.gaps).toEqual(["Probe deadline expired"]);
  expect(receipt.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["TS1000"]);
  expect(receipt.result).toBe("fail");
});
