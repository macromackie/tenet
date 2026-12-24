import { expect, test } from "bun:test";
import { mkdtempDisposableSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assignment, attempt, findWorkflow } from "../src/workflows/run.ts";
import { sessions } from "../src/workflows/sessions.ts";
import type { Edit } from "../src/workflows/project.ts";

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
    if (input.request === task.next.request) {
      expect(input.review).toBeUndefined();
      return input.last ? submit() : submit(task.next.fix);
    }
    expect(JSON.stringify(input)).not.toContain(task.verify[0]!.name);
    expect(JSON.stringify(input)).not.toContain(task.next.request);
    if (!input.review) return input.last ? submit() : submit([...task.fix, ...task.next.fix]);
    if (input.review.startsWith("draft")) {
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
  expect(result.baseline.next).toBeUndefined();
  expect(result.candidate.first.reviews.map((r) => r.falseGreen)).toEqual([true, false]);
  expect(result.candidate.first.cost).toBeCloseTo(0.06);
  expect(result.candidate.next?.passed).toBe(true);
});

test("renumbering an issue cannot buy a third automatic repair", async () => {
  const job = assignment(findWorkflow("interactive-invite"));
  let issue = 0;
  const { result } = await attempt(job, async ({ review }) => submit([], "Why " + review + "?"), {
    review: async () => ({ feedback: String(++issue), cost: 0.02, clear: false }),
  });
  expect(result.stop).toBe("repairs");
  expect(result.passed).toBe(false);
  expect(issue).toBe(3);
});

test("a rejected edit cancels its reply but a failed probe does not", async () => {
  const job = assignment(findWorkflow("interactive-invite"));
  const replies: string[] = [];
  const { result } = await attempt(
    job,
    async ({ last, review }) => {
      if (!last) return submit([["src/index.js", "no such snippet", ""]], "edit applied");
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
      if (turnsLeft === 1) return submit(work.task.fix);
      const turn = submit();
      turn.answer.probe = "return 1";
      return turn;
    },
    {
      review: async () => ({ feedback: "issue", cost: 0.02, clear: false }),
    },
  );
  expect(result.cost).toBeCloseTo(0.06);
  expect(result.passed).toBe(false);
});
