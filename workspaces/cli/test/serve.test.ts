import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { readJson, tenetFolder } from "../src/memory.ts";
import { serve } from "../src/serve.ts";
import { type Recorded, tracesFolder } from "../src/trace.ts";
import { FILES, problem, Repository } from "./fixture.ts";

test("every run records who was asked what, and only this machine can read it", async () => {
  using repository = new Repository(FILES);
  repository.write({ "src/a.ts": "export const x = 1;\n" });
  await repository.check({
    review: (_transcript, time) =>
      time === 1 ? ["read", { path: "src/b.ts" }] : { problems: [problem("src/a.ts", "x = 1")] },
    check: (_transcript, time) => (time === 1 ? { doneWhen: "" } : {}),
  });
  const folder = tenetFolder(repository.root);
  const [name = ""] = readdirSync(tracesFolder(folder));
  const run = readJson(join(tracesFolder(folder), name)) as Recorded;
  expect(run).toMatchObject({ branch: "change", files: 1, open: 1, contracts: [{ result: "broken" }] });
  expect(run.measurements).toMatchObject({ added: 1, removed: 1, copied: 0 });
  const [reviewer, second] = run.agents;
  expect(reviewer).toMatchObject({ role: "review", files: ["src/a.ts"] });
  expect(reviewer!.promptChars!.shared).toBeGreaterThan(0);
  expect(reviewer!.promptChars!.question).toBeGreaterThan(0);
  expect(reviewer!.calls.map(({ turn, asked }) => [turn, asked?.length])).toEqual([
    [1, 1],
    [2, 0],
  ]);
  // The page joins the two by these words.
  expect(second).toMatchObject({
    role: "check",
    problems: ["x = 1 is wrong."],
    validationErrors: [expect.stringContaining("doneWhen")],
    answer: { findings: [{ stands: true }] },
  });

  using server = serve(folder, 0);
  const get = (path: string, host = "localhost") => fetch(new URL(path, server.url), { headers: { host } });
  expect(await (await get("/runs")).json()).toMatchObject([{ id: name, agents: 2, open: 1 }]);
  expect(await (await get(`/runs/${name}`)).json()).toEqual(run);
  expect((await get("/runs", "elsewhere.example")).status).toBe(403);
  expect((await get("/runs/..%2Fchange.json")).status).toBe(404);
});
