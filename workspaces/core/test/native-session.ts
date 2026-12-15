import { expect } from "bun:test";
import { Deferred, Effect } from "effect";
import type { Snapshot } from "../src/snapshot/index.ts";
import type { Command } from "../src/sandbox/index.ts";

// A held compiler is released only by cleanup of the other sandbox session.
export const mixedSession = Effect.fnUntraced(function* (view: Snapshot) {
  const started = yield* Deferred.make<void>();
  const released = yield* Deferred.make<void>();
  const output = { end: "exit" as const, code: 0, stdout: "", stderr: "", truncated: false };
  const prepare = (snapshot: unknown, cmd: Command) =>
    Effect.succeed({
      identity: "a".repeat(64),
      run: () =>
        Effect.gen(function* () {
          expect(snapshot).toBe(view);
          yield* Deferred.succeed(started, undefined);
          yield* Deferred.await(released);
          return cmd.argv[0] === "cargo"
            ? { ...output, stdout: '{"reason":"build-finished","success":true}' }
            : output;
        }),
    });
  const ran: string[] = [];
  const session = Effect.acquireRelease(
    Effect.succeed({
      prepare: (snapshot: unknown, cmd: Command) => {
        expect(snapshot).toBe(view);
        return Effect.succeed({
          identity: "b".repeat(64),
          run: () =>
            Effect.gen(function* () {
              yield* Deferred.await(started);
              ran.push(cmd.argv[0]);
              return cmd.argv[0] === "oxlint"
                ? { ...output, stdout: '{"diagnostics":[]}' }
                : output;
            }),
        });
      },
    }),
    () => Deferred.succeed(released, undefined),
  );
  return { prepare, session, ran };
});
