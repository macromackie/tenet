import { expect, test } from "bun:test";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inParallel } from "../src/parallel.ts";

test("a failed trial stops new work and lets in-flight trials save their results", async () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), "tenet-results-"));
  const save = join(dir.path, "run.json");
  const started: string[] = [];
  const pending = Promise.withResolvers<void>();
  const work = inParallel(
    ["failed", "running", "queued"],
    async (name) => {
      started.push(name);
      if (name === "failed") throw new Error("Source unavailable");
      await pending.promise;
      return name;
    },
    { "at-once": "2", save },
  );
  pending.resolve();
  await expect(work).rejects.toThrow("Source unavailable");
  expect(started).toEqual(["failed", "running"]);
  expect(await Bun.file(save).json()).toEqual(["running"]);
});
