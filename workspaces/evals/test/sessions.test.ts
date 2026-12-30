import { expect, test } from "bun:test";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ownerDecision } from "@tenet/cli/cli";
import { callerContract, withDraft } from "../src/cases.ts";
import { compare, followUp, reviewer, type Round, trials } from "../src/sessions.ts";
import { finishAttempt, ReviewSession, sessionBudget, sessionOptions } from "../src/turn.ts";
import { assignment, attempt, correct, type Editor, handoff } from "../src/workflows/run.ts";
import { findWorkflow } from "../src/workflows/sets.ts";
import { sessions } from "../src/workflows/sessions.ts";
import type { Edit } from "../src/workflows/project.ts";

test("who starts alternates across tasks and repeated trials", async () => {
  const jobs = trials(["first", "second"], 2);
  const orders = [];
  for (const { task, trial, index } of jobs) {
    const { order } = await compare(index, async (arm) => arm);
    orders.push([task, trial, ...order]);
  }
  expect(orders).toEqual([
    ["first", 1, "alone", "tenet"],
    ["second", 1, "tenet", "alone"],
    ["first", 2, "tenet", "alone"],
    ["second", 2, "alone", "tenet"],
  ]);
});

test("only verified submissions get a follow-up and each author does its own work", async () => {
  let probes = 0;
  let runs = 0;
  const next = (passed: boolean, solved: boolean) =>
    followUp(
      "Add a filter",
      { passed },
      async () => {
        probes++;
        return solved;
      },
      async () => ({ result: ++runs }),
    );

  expect((await next(false, false)).result).toBeUndefined();
  expect(probes).toBe(0);
  expect(await next(true, true)).toMatchObject({ alreadySolved: true, result: undefined });
  expect((await next(true, false)).result).toBe(1);
  expect((await next(true, false)).result).toBe(2);
  expect(probes).toBe(3);
});

test("a deadline reached before launch leaves the review unfinished without counting an invocation", async () => {
  const files = { "src/index.ts": "export const size = 2;" };
  const rounds: Round[] = [];
  await withDraft({ "src/index.ts": "export const size = 1;" }, files, async ({ root }) => {
    const run = reviewer("unused", root, files, rounds);
    const result = await run(files, performance.now() - 1, "");
    expect(result.clear).toBe(false);
    expect(result.unfinished).toContain("No verdict.");
    expect(rounds).toHaveLength(0);
  });
});

test("a correct submission needs time for verification", () => {
  const started = performance.now();
  const clock = { started, stopAt: Infinity };
  expect(finishAttempt("finished", clock, true).passed).toBe(true);
  expect(finishAttempt("finished", clock, false).passed).toBe(false);
  expect(finishAttempt("open", clock, true).passed).toBe(false);
  const late = finishAttempt("finished", { started, stopAt: started - 1 }, true);
  expect(late).toMatchObject({ stop: "time", passed: false });
});

test("an unaided author can escalate alone and sees no review actions", () => {
  const session = new ReviewSession({}, {}, Infinity);
  expect(Object.keys(sessionOptions(session.context()).actions)).toEqual(["escalate", "finish"]);
  expect(session.command({ ...probe().answer, escalate: '""', reply: "''" })).toEqual({});
  const dispute = { escalate: "Which of the two priorities is required?" };
  expect(session.command({ ...dispute, read: ["x.py"] })).toHaveProperty("error");
  expect(session.command({ ...dispute, probe: "return 1" })).toHaveProperty("error");
  expect(session.command(dispute)).toEqual({ escalate: true });
  const draft = new ReviewSession(undefined, {}, Infinity);
  expect(Object.keys(sessionOptions(draft.context()).actions)).toEqual(["finish"]);
  expect(draft.command(dispute)).toHaveProperty("error");
});

function submit(edits: Edit[], reply = "") {
  return {
    cost: 0.01,
    answer: {
      edits: edits.map(([path, replace, text]) => ({ path, replace, with: text })),
      probe: "",
      reply,
    },
  };
}

const finish = () => ({ cost: 0.01, answer: { finish: true } });
const probe = (script = "return 1") => ({ cost: 0.01, answer: { probe: script } });

function reviewDraft() {
  const turn = probe();
  return { ...turn, answer: { ...turn.answer, verify: true } };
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
  test "$#" = 0
  test "$tree" != "$(cat .tenet/first)"
  if test "${name}" = stale; then tree=$(cat .tenet/first); fi
  echo "edits reviewed"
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
  const edit: Editor = async (input) => {
    const alone = input.reviewState === "alone";
    expect(Object.keys(input.files).some((name) => name.startsWith(".contracts/"))).toBe(!alone);
    const next = input.request === task.next.request;
    expect(input.files["REQUEST.md"]).toBeUndefined();
    expect(input.previousRequest).toBe(next ? task.request : undefined);
    expect(input.files[".contracts/every-contract-can-be-broken.md"]).toBeUndefined();
    if (!alone) expect(input.files[".contracts/callers.md"]).toBe("Keep the behavior callers rely on");
    if (!next) {
      expect(JSON.stringify(input)).not.toContain(task.verify[0]!.name);
      expect(JSON.stringify(input)).not.toContain(task.next.request);
    }
    const fix = submit(next ? task.next.fix : task.fix);
    if (alone) return input.last?.applied.length ? finish() : fix;
    if (input.reviewState === "unfinished") {
      return { cost: 0.01, answer: { escalate: "The tree changed during review." } };
    }
    if (next && input.review) {
      expect(input.review).toStartWith("draft");
      return finish();
    }
    if (!input.review) {
      const action = next ? fix : probe();
      return { ...action, answer: { ...action.answer, verify: true } };
    }
    if (input.review.startsWith("draft")) {
      expect(input.last?.probe?.output).toBe("1");
      expect(input.review.includes("Full diagnosis")).toBe(input.review.includes(".tenet/issues.txt"));
      expect(sessionOptions(input).actions.reply).toBeUndefined();
      return { ...fix, answer: { ...fix.answer, verify: true } };
    }
    expect(input.review.trim()).toBe("edits reviewed");
    return finish();
  };
  const { tenet: stale } = await sessions(work, binary("stale"), 1, edit);
  expect(stale.first.passed).toBe(false);
  expect(stale.first.chargedSeconds).toBe(sessionBudget.seconds);
  expect(stale.first.clearedRepair).toBe(false);
  expect(stale.next[0]?.result).toBeUndefined();
  const result = await sessions(work, binary("current"), 0, edit);
  expect(result.alone.first.passed).toBe(true);
  expect(result.alone.next[0]?.result?.passed).toBe(true);
  expect(result.alone.next[0]?.result?.reviews).toHaveLength(0);
  expect(result.tenet.first.reviews.map((r) => r.falseGreen)).toEqual([true, false]);
  expect(result.tenet.first.cost).toBeCloseTo(0.07);
  expect(result.tenet.first.clearedRepair).toBe(true);
  expect(result.tenet.next[0]?.result?.passed).toBe(true);
  expect(result.tenet.next[0]?.result?.reviews).toHaveLength(1);
});

test("an empty workflow starts with implementation and no draft review", async () => {
  const work = findWorkflow("provider-replay");
  const job = assignment(work);
  let reviews = 0;
  const { result } = await attempt(
    { ...job, base: job.draft },
    async ({ last }) => {
      if (!last) return submit([], "I handled the retry");
      if (!last.error) return finish();
      expect(last.error).toContain("No open review to answer");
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
      async ({ last, before, changedSinceReview }) => {
        if (!last) return reviewDraft();
        if (last?.probe) return submit(work.task.fix);
        if (last?.applied.includes("README.md")) {
          expect(before["README.md"]).toBe(readme);
          expect(new Set(changedSinceReview)).toEqual(
            new Set(["README.md", ...work.task.fix.map(([path]) => path)]),
          );
          return verify ? { cost: 0.01, answer: { verify } } : finish();
        }
        if (last?.applied.length) return submit([["README.md", readme, updated]]);
        return finish();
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

test("a premature submission and a probe on unchanged files leave the issue open for a reply", async () => {
  const job = assignment(findWorkflow("interactive-invite"));
  const replies: string[] = [];
  const question = "Does issue 1 apply to interactive invitations?";
  const turns = [reviewDraft(), finish(), reviewDraft(), submit([], question), finish()];
  const { result } = await attempt(job, async () => turns.shift()!, {
    review: async (_, __, reply) => {
      replies.push(reply);
      return { feedback: reply ? "clear" : "open", cost: 0.02, clear: !!reply };
    },
  });
  expect(replies).toEqual(["", question]);
  expect(result.passed).toBe(true);
  expect(result.cost).toBeCloseTo(0.09);
});

test("a disputed issue needs fresh evidence before another reply", async () => {
  const job = assignment(findWorkflow("interactive-invite"));
  const disputed = `   > tenet reply "1 ..."\n   ${ownerDecision}\n\nAfter editing, run tenet.`;
  const reports = [
    "Initial report",
    disputed + '\nFor a question or exception, tenet reply "2 ..." also checks your edits.',
    disputed,
    "clear",
  ];
  const turns = [
    reviewDraft(),
    submit([], "Why is this required?"),
    submit([], "Issue 2 concerns another caller."),
    submit([], "Same reason again."),
    probe("@rerun"),
    probe("return 2"),
    submit([], "The new check covers both callers."),
    finish(),
  ];
  const replies: string[] = [];
  const { result } = await attempt(
    job,
    async (input) => {
      expect(sessionOptions(input).instructions.includes("@rerun")).toBe(!!input.last?.script);
      if (input.review === disputed) {
        expect(JSON.stringify(input)).not.toContain("Initial report");
        expect(input.lastReply).toBe("Issue 2 concerns another caller.");
        expect(!!sessionOptions(input).actions.reply).toBe(input.last?.script === "return 2");
      }
      return turns.shift()!;
    },
    {
      review: async (_, __, reply) => {
        replies.push(reply);
        const feedback = reports.shift()!;
        return { feedback, clear: feedback === "clear", cost: 0.01 };
      },
    },
  );
  expect(result.passed).toBe(true);
  expect(replies.at(-1)).toBe("The new check covers both callers.");
});

test("a fourth review can settle the work but repeated replies cannot renew the spending limit", async () => {
  const job = assignment(findWorkflow("interactive-invite"));
  async function tryReplies(clearOn: number) {
    let calls = 0;
    const { result } = await attempt(
      job,
      async ({ review, last }) => {
        if (!last) return reviewDraft();
        return review === "clear" ? finish() : submit([], "Why " + review + "?");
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

test("a working change with no applicable contract stops after one review without passing", async () => {
  using folder = mkdtempDisposableSync(join(tmpdir(), "tenet-cli-"));
  const binary = join(folder.path, "tenet");
  const job = assignment(findWorkflow("interactive-invite"), "alone");
  const base = { ...job.base, ".contracts/callers.md": callerContract("docs/**") };
  const rounds: Round[] = [];
  const { result } = await withDraft(base, job.draft, async ({ root, tree }) => {
    writeFileSync(binary, `#!/bin/sh\necho "No verdict · tree ${tree.slice(0, 7)}"\nexit 2\n`, {
      mode: 0o755,
    });
    return attempt(
      job,
      async ({ last }) => (last ? { cost: 0.01, answer: { retry: true } } : reviewDraft()),
      { review: reviewer(binary, root, job.draft, rounds) },
    );
  });
  expect(correct(result)).toBe(true);
  expect(result.stop).toBe("uncovered");
  expect(result.passed).toBe(false);
  expect(result.steps).toHaveLength(1);
  expect(rounds).toHaveLength(1);
  expect(rounds[0]?.feedback).toContain("No verdict");
  expect(rounds[0]?.unfinished.length).toBeGreaterThan(0);
});

test("only an unfinished review can be retried and it keeps the exact reply", async () => {
  const replies: string[] = [];
  const { result } = await attempt(
    assignment(findWorkflow("interactive-invite")),
    async ({ review, last }) => {
      if (!last) return reviewDraft();
      if (review === "clear") return finish();
      if (review === "open" && last?.error) {
        expect(last.error).toBe("There is no interrupted review to retry.");
        const reply = submit([], "1 already covered");
        return { ...reply, answer: { ...reply.answer, verify: true } };
      }
      return { cost: 0.01, answer: { retry: true } };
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
    async ({ last, review }) => {
      if (!last) return reviewDraft();
      if (!last?.error) return submit([["src/index.js", "no such snippet", ""]], "edit applied");
      if (review === "clear") return finish();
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
  expect(result.steps.filter((step) => step.editRejected)).toEqual([result.steps[1]!]);
  expect(result.passed).toBe(true);
});

test("a last-turn edit cannot spend another review without a turn to submit", async () => {
  const work = findWorkflow("retry-budget");
  const { result } = await attempt(
    assignment(work),
    async (input) => {
      if (!input.last) return reviewDraft();
      if (input.turnsLeft === 2) expect(sessionOptions(input).actions.verify).toBeDefined();
      if (input.turnsLeft === 1) {
        expect(Object.keys(sessionOptions(input).actions)).toEqual(["escalate"]);
        return submit(work.task.fix, "fixed");
      }
      return probe();
    },
    {
      review: async () => ({ feedback: "issue", cost: 0.02, clear: false }),
    },
  );
  expect(result.cost).toBeCloseTo(sessionBudget.turns * 0.01 + 0.02);
  expect(result.passed).toBe(false);
});
