import { expect, test } from "bun:test";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReviewSession, sessionBudget } from "../src/turn.ts";
import { assignment, attempt, handoff } from "../src/workflows/run.ts";
import { findWorkflow } from "../src/workflows/sets.ts";
import { sessions } from "../src/workflows/sessions.ts";
import type { Edit } from "../src/workflows/project.ts";

test("only a standalone request can hand work to an owner", () => {
  const session = new ReviewSession({}, {}, Infinity);
  expect(session.command({ ...probe().answer, escalate: '""', reply: "''" })).toEqual({});
  const dispute = { ...submit().answer, escalate: "Which of the two priorities is required?" };
  expect(session.command({ ...dispute, read: ["x.py"] })).toHaveProperty("error");
  expect(session.command({ ...dispute, probe: "return 1" })).toHaveProperty("error");
  expect(session.command(dispute)).toEqual({ escalate: true });
});

function submit(edits: Edit[] = [], reply = "") {
  return {
    cost: 0.01,
    answer: {
      edits: edits.map(([path, replace, text]) => ({ path, replace, with: text })),
      probe: "",
      reply,
    },
  };
}

function probe() {
  const turn = submit();
  turn.answer.probe = "return 1";
  return turn;
}

test("a green on the draft cannot clear the author's edits or earn a follow-up", async () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "tenet-cli-"));
  function binary(name: string) {
    const path = join(folder.path, name);
    writeFileSync(
      path,
      `#!/bin/sh
set -eu
git add -A
tree=$(git write-tree)
mkdir -p .tenet/traces
if test -f .tenet/first; then
  test -f .tenet/issues.txt
  test "$1 $2 $3" = "reply -- 1 fixed"
  test "$tree" != "$(cat .tenet/first)"
  if test "${name}" = stale; then tree=$(cat .tenet/first); fi
  echo "reply received"
else
  echo "$tree" > .tenet/first
  echo "draft"
  echo "Full diagnosis" > .tenet/issues.txt
  if test "${name}" = current; then echo "Read .tenet/issues.txt before editing."; fi
fi
echo '{"tree":"'"$tree"'","unfinished":0,"open":0,"contracts":[{"result":"kept"}],"agents":[{"calls":[{"cost":0.02}]}]}' > .tenet/traces/$$.json
`,
      { mode: 0o755 },
    );
    return path;
  }
  const work = findWorkflow("provider-replay");
  const { task } = work;
  const binaries = { baseline: binary("stale"), candidate: binary("current") };
  const result = await sessions(work, binaries, 0, async (input) => {
    if (input.independent) {
      expect(input.review).toBeUndefined();
      return probe();
    }
    if (input.request === task.next.request) {
      expect(input.review).toBeUndefined();
      return input.last?.applied.length ? submit() : submit(task.next.fix);
    }
    expect(JSON.stringify(input)).not.toContain(task.verify[0]!.name);
    expect(JSON.stringify(input)).not.toContain(task.next.request);
    if (!input.review) return input.last?.applied.length ? submit() : submit([...task.fix, ...task.next.fix]);
    if (input.review.startsWith("draft")) {
      expect(input.last?.probe?.output).toBe("1");
      expect(input.review.includes("Full diagnosis")).toBe(input.review.includes(".tenet/issues.txt"));
      return submit(task.fix, "1 fixed");
    }
    expect(input.review.trim()).toBe("reply received");
    return submit();
  });
  expect(result.alone.first.passed).toBe(true);
  expect(result.alone.alreadySolved).toBe(true);
  expect(result.alone.next).toBeUndefined();
  expect(result.baseline.first.passed).toBe(false);
  expect(result.baseline.first.chargedSeconds).toBe(sessionBudget.seconds);
  expect(result.baseline.first.clearedRepair).toBe(false);
  expect(result.baseline.next).toBeUndefined();
  expect(result.candidate.first.reviews.map((r) => r.falseGreen)).toEqual([true, false]);
  expect(result.candidate.first.cost).toBeCloseTo(0.07);
  expect(result.candidate.first.clearedRepair).toBe(true);
  expect(result.candidate.next?.passed).toBe(true);
});

test("an empty workflow starts with implementation and no draft review", async () => {
  const work = findWorkflow("provider-replay");
  const job = assignment(work);
  let reviews = 0;
  const { result } = await attempt(
    { ...job, base: job.draft },
    async ({ independent, last }) => {
      expect(independent).toBeUndefined();
      if (!last) return submit([], "I handled the retry");
      if (!last.error) return submit();
      expect(last.error).toContain("No review to reply to yet");
      const turn = submit(work.task.fix);
      return { ...turn, answer: { ...turn.answer, verify: true } };
    },
    {
      review: async (files) => {
        reviews++;
        expect(files).not.toEqual(job.draft);
        return { feedback: "pass", clear: true, cost: 0.01 };
      },
    },
  );
  expect(result.passed).toBe(true);
  expect(reviews).toBe(1);
});

test("only an explicit review of the complete batch can clear it for submission", async () => {
  const work = findWorkflow("provider-replay");
  const job = assignment(work);
  const readme = job.draft["README.md"]!;
  const updated = readme + "\nDuplicate receipts are recorded too.";
  for (const verify of [false, true]) {
    const reviewed: string[] = [];
    const { result } = await attempt(
      job,
      async ({ independent, last }) => {
        if (independent) return probe();
        if (last?.probe) return submit(work.task.fix);
        if (last?.applied.includes("README.md")) {
          const turn = submit();
          return { ...turn, answer: { ...turn.answer, verify } };
        }
        if (last?.applied.length) return submit([["README.md", readme, updated]]);
        return submit();
      },
      {
        review: async (files) => {
          reviewed.push(files["README.md"]!);
          return { feedback: "clear", cost: 0.02, clear: true };
        },
      },
    );
    expect(reviewed).toEqual(verify ? [readme, updated] : [readme]);
    expect(result.passed).toBe(verify);
  }
});

test("a fourth review can settle the work but repeated replies cannot renew the spending limit", async () => {
  const job = assignment(findWorkflow("interactive-invite"));
  async function tryReplies(clearOn: number) {
    let calls = 0;
    const { result } = await attempt(
      job,
      async ({ review, independent }) => {
        if (independent) return probe();
        return review === "clear" ? submit() : submit([], "Why " + review + "?");
      },
      {
        review: async () => {
          const clear = ++calls === clearOn;
          return { feedback: clear ? "clear" : String(calls), cost: 0.2, clear };
        },
      },
    );
    return { calls, result };
  }
  expect((await tryReplies(4)).result.passed).toBe(true);
  const { calls, result } = await tryReplies(6);
  expect(result.stop).toBe("cost");
  expect(result.passed).toBe(false);
  expect(calls).toBe(5);
});

test("the follow-up names the active request and keeps the original requirements for contracts", () => {
  const work = findWorkflow("provider-replay");
  const job = assignment(work);
  const next = handoff(job, work.task, job.draft);
  expect(next.draft["REQUEST.md"]).toStartWith(`# Current request\n\n${next.request}`);
  expect(next.draft["REQUEST.md"]).toContain(`# Previous request\n\n${job.request}`);
  expect(next.base).toEqual(next.draft);
  expect(job.draft["REQUEST.md"]).toBe(job.request);
});

test("only an unfinished review can be retried and it keeps the exact reply", async () => {
  const replies: string[] = [];
  const { result } = await attempt(
    assignment(findWorkflow("interactive-invite")),
    async ({ independent, review, last }) => {
      if (independent) return probe();
      if (review === "clear") return submit();
      if (review === "open" && last?.error) {
        expect(last.error).toBe("There is no interrupted review to retry.");
        return submit([], "1 already covered");
      }
      const turn = submit();
      return { ...turn, answer: { ...turn.answer, retry: true } };
    },
    {
      review: async (_, __, reply) => {
        replies.push(reply);
        if (replies.length === 1) return { feedback: "open", cost: 0.02, clear: false };
        if (replies.length < 4)
          return {
            feedback: "interrupted",
            cost: 0.02,
            clear: false,
            unfinished: ["The review did not finish."],
          };
        return { feedback: "clear", cost: 0.02, clear: true };
      },
    },
  );
  expect(replies).toEqual(["", "1 already covered", "1 already covered", "1 already covered"]);
  expect(result.cost).toBeCloseTo(0.14);
  expect(result.passed).toBe(true);
});

test("a rejected edit cancels its reply but a failed probe does not", async () => {
  const job = assignment(findWorkflow("interactive-invite"));
  const replies: string[] = [];
  const { result } = await attempt(
    job,
    async ({ independent, last, review }) => {
      if (independent) return probe();
      if (!last?.error) return submit([["src/index.js", "no such snippet", ""]], "edit applied");
      if (review === "clear") return submit();
      const turn = submit([], "check the exception");
      turn.answer.probe = 'throw Error("probe failed")';
      return turn;
    },
    {
      review: async (_, __, reply) => {
        replies.push(reply);
        return { feedback: reply ? "clear" : "open", cost: 0.02, clear: !!reply };
      },
    },
  );
  expect(replies).toEqual(["", "check the exception"]);
  expect(result.passed).toBe(true);
});

test("a last-turn edit cannot spend another review without a turn to submit", async () => {
  const work = findWorkflow("retry-budget");
  const { result } = await attempt(
    assignment(work),
    async ({ turnsLeft }) => {
      if (turnsLeft === 1) return submit(work.task.fix, "fixed");
      return probe();
    },
    {
      review: async () => ({ feedback: "issue", cost: 0.02, clear: false }),
    },
  );
  expect(result.cost).toBeCloseTo(sessionBudget.turns * 0.01 + 0.02);
  expect(result.passed).toBe(false);
});
