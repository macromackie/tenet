import { expect, spyOn, test } from "bun:test";
import type { Tx } from "../src/db.ts";
import { type Job, recordFailure } from "../src/queue/worker.ts";

function failedJob(attempts: number): Job {
  return { id: "7", kind: "photos.sweep", payload: null as never, attempts };
}

function recordingTx() {
  const queries: { text: string; values: unknown[] }[] = [];
  const tx: Tx = {
    query: async (text, values = []) => {
      queries.push({ text, values });
      return [];
    },
  };
  return { tx, queries };
}

test("a failed job waits longer before each attempt", async () => {
  spyOn(console, "error").mockImplementation(() => {});
  const { tx, queries } = recordingTx();
  await recordFailure(tx, failedJob(1), new Error("the bucket is down"));
  await recordFailure(tx, failedJob(2), new Error("the bucket is down"));
  expect(queries.map(({ values }) => values[2])).toEqual([2, 4]);
});

test("a job is given up after its fifth attempt", async () => {
  spyOn(console, "error").mockImplementation(() => {});
  const { tx, queries } = recordingTx();
  await recordFailure(tx, failedJob(5), new Error("the bucket is down"));
  expect(queries).toHaveLength(1);
  expect(queries[0]?.text).toContain("'dead'");
});
