import { expect, test } from "bun:test";
import { fauxToolCall as call, type TranscriptContext } from "@earendil-works/pi-ai";
import { assignment, tools } from "../review/challenge.ts";
import { commit } from "../fixture.ts";
import {
  check,
  direct,
  fixture,
  options,
  parsedResults,
  pass,
  reply,
  script,
} from "../review/harness.ts";
import type { ChecklistDoc } from "../../src/check/index.ts";

const claim = "C1";
function investigate(ctx: TranscriptContext) {
  const [policy, file] = parsedResults(ctx);
  if (!file)
    return reply(
      call("read", { claim, kind: "policy" }),
      call("read", { claim, kind: "file", path: "mail.ts" }),
      call("read", { claim, kind: "diff", path: "mail.ts" }),
      call("read", { claim, kind: "graph", op: "imports", input: "mail.ts" }),
      call("history_list", { run: "R1", claim }),
      call("search", { claim, side: "head", term: "retry", glob: "notes/*.txt" }),
    );
  return reply(call("finish", { decide: [pass(claim, [...policy.refs, ...file.refs])] }));
}

test.concurrent("scoped consultations survive unrelated edits but reopen for transitive inputs and new search hits", async () => {
  using repo = fixture();
  repo.write("bridge.ts", 'export {value} from "./input";');
  repo.write("input.ts", "export const value = 1;");
  repo.write("notes/a.txt", "initial");
  commit(repo.root);
  expect((await check(repo.root)).exit).toBe(0);
  repo.write("mail.ts", 'export {value as send} from "./bridge";');
  const events: ChecklistDoc[] = [];
  const run = (fresh = false) =>
    check(
      repo.root,
      script(fresh ? direct : investigate).stream,
      options,
      events,
      fresh,
      "changed",
    );
  const first = await run();
  expect(first.exit).toBe(0);
  expect(events.at(-1)?.consultations?.map((q) => q.kind)).toEqual(
    expect.arrayContaining(["history", "graph", "diff", "search"]),
  );
  repo.write("notes/a.txt", "unrelated");
  repo.write("other.txt", "retry");
  const warm = await run();
  expect(warm.counts.unchanged).toBe(1);
  expect(warm.spend.requests).toBe(0);
  repo.write("input.ts", "export const value = 2;");
  const transitive = await run();
  expect(transitive.counts.pass).toBe(1);
  expect(transitive.claims[0]?.why.some((w) => w.key.endsWith("/input.ts"))).toBeTrue();
  repo.write("notes/b.txt", "retry");
  const hit = await run();
  expect(hit.counts.pass).toBe(1);
  expect(hit.claims[0]?.why.some((w) => w.key.includes("/search/"))).toBeTrue();
  expect(hit.exit).toBe((await run(true)).exit);
}, 30000);

function batchReview(ctx: TranscriptContext) {
  const [first, second] = parsedResults(ctx);
  const claims = ["C1", "C2"];
  if (tools(ctx).includes("delegate")) {
    if (!first) return reply(call("history_list", { run: "R1", claim }));
    if (!second) return reply(call("delegate", { claims }));
    return reply(call("finish", { accept: second.refs }));
  }
  if (!first) return reply(call("read", { claim, kind: "diff" }));
  const { batch } = assignment(ctx);
  const reads = parsedResults(ctx).slice(1);
  if (!reads.length)
    return reply(
      ...claims.flatMap((claim) => [
        call("read", { claim, kind: "policy" }),
        call("read", { claim, kind: "file", path: "mail.ts" }),
      ]),
    );
  const decisions = claims.map((id, i) =>
    pass(id, [...reads[2 * i].refs, ...reads[2 * i + 1].refs]),
  );
  return reply(call("report", { batch, decisions, final: true }));
}

test.concurrent("a worker's unrestricted listing reopens its claim without invalidating a sibling", async () => {
  using repo = fixture("\n## Retry {#retry}\nAvoid retries.");
  commit(repo.root);
  await check(repo.root, script(batchReview).stream, options, [], false, "changed");
  repo.write("mail.ts", "export const send = 2;");
  const events: ChecklistDoc[] = [];
  const first = await check(
    repo.root,
    script(batchReview).stream,
    options,
    events,
    false,
    "changed",
  );
  expect(first.exit).toBe(0);
  const queries = events.at(-1)?.consultations;
  const history = queries?.find((q) => q.kind === "history");
  expect(history?.claims).toHaveLength(1);
  expect(history?.claims[0]?.claim).toBe(first.claims[0]?.id);
  expect(queries?.some((q) => q.kind === "diff" && q.assignment)).toBeTrue();
  repo.write("notes.txt", "unrelated");
  const warm = await check(repo.root, script(direct).stream, options, [], false, "changed");
  expect(warm.claims.map((c) => c.state)).toEqual(["pass", "unchanged"]);
}, 30000);
