import { expect, test } from "bun:test";
import { Effect } from "effect";
import { execError } from "../src/sandbox/errors.ts";
import { sampleScratch } from "../src/sandbox/limits.ts";
test("scratch monitoring retries a disappearing compiler temporary and requires a complete sample", async () => {
  const missing = execError("du: /scratch/target.tmp: No such file or directory");
  let calls = 0;
  const read = Effect.suspend(() =>
    ++calls === 1 ? Effect.fail(missing) : Effect.succeed("25 /scratch"),
  );
  expect(await Effect.runPromise(sampleScratch(read))).toBe("25 /scratch");
  expect(calls).toBe(2);
  for (const [error, expected] of [
    [missing, 3],
    [execError("Permission denied"), 1],
  ] as const) {
    calls = 0;
    const fail = Effect.suspend(() => {
      calls++;
      return Effect.fail(error);
    });
    expect(await Effect.runPromise(Effect.flip(sampleScratch(fail)))).toEqual(error);
    expect(calls).toBe(expected);
  }
});
