import { expect, test } from "bun:test";
import { Effect, Schedule } from "effect";
import { directory } from "../fixture.ts";
import * as S from "../../src/sandbox/index.ts";
import { runProcess } from "../../src/sandbox/process.ts";
import { sampleScratch } from "../../src/sandbox/limits.ts";
const afterOutput = Effect.fnUntraced(function* (timeout: S.SandboxTimeoutError) {
  using repo = directory();
  const marker = Bun.file(repo.root + "/written");
  const written = Effect.promise(() => marker.exists()).pipe(
    Effect.repeat({ until: Boolean, schedule: Schedule.spaced(5) }),
  );
  return yield* Effect.flip(
    runProcess(
      { argv: ["/bin/sh", "-c", "echo diagnostic && : > written"], cwd: repo.root, env: {} },
      S.defaults,
      () => Effect.andThen(written, Effect.asVoid(sampleScratch(Effect.fail(timeout)))),
    ),
  );
});

test("accounting retries keep their budget and cannot certify a completed command", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const slow = runProcess(
        { argv: ["/bin/sleep", "10"], cwd: "/", env: {} },
        { ms: 40, bytes: 4096 },
        undefined,
        "accounting",
      );
      const timeout = yield* Effect.flip(slow);
      if (!(timeout instanceof S.SandboxTimeoutError))
        throw new Error("Expected accounting timeout");
      expect(timeout.timeout).toEqual({
        phase: "accounting",
        reason: "accounting",
        budgetMs: 40,
        remainingMs: null,
      });
      let calls = 0;
      const read = Effect.suspend(() =>
        ++calls === 2 ? Effect.succeed("42") : Effect.fail(timeout),
      );
      expect(yield* sampleScratch(read)).toBe("42");
      const exhausted = yield* Effect.flip(
        sampleScratch(read).pipe(Effect.provideService(S.ProbeDeadline, 0)),
      );
      expect(exhausted).toMatchObject({
        _tag: "SandboxDeadlineError",
        timeout: { phase: "accounting", reason: "deadline", remainingMs: 0 },
      });
      expect(calls).toBe(2);
      const parent = yield* afterOutput(timeout);
      expect(parent).toMatchObject({
        _tag: "SandboxTimeoutError",
        timeout: timeout.timeout,
        commandOutput: true,
      });
      if (parent instanceof S.SandboxTimeoutError)
        expect(new TextDecoder().decode(parent.stdout.bytes)).toBe("diagnostic\n");
    }),
  ));
