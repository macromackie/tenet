import { expect, test } from "bun:test";
import type { Pair } from "../src/incidents/experiment.ts";
import { report, sessionReport } from "../src/incidents/report.ts";
import { authorModel } from "../src/model.ts";
import { bundleReport } from "../src/report.ts";

function outcome(correct: boolean, stop = "finished"): Pair["draft"] {
  const ok = { ok: true, output: "" };
  return {
    done: stop === "finished",
    passed: correct && stop === "finished",
    checks: { correct, example: ok, requested: { ...ok, ok: correct }, preserved: ok, earlier: undefined },
    stop,
    changes: {},
    seconds: 5,
    cost: 0.02,
    steps: [],
    advice: undefined,
  };
}

function pair(name: string, alone: boolean, assisted: boolean): Pair {
  return {
    name,
    repo: "example/one",
    inputs: name,
    before: "",
    request: "",
    model: authorModel,
    assistedFirst: false,
    draft: outcome(false),
    alone: outcome(alone),
    assisted: {
      ...outcome(assisted),
      advice: {
        reports: { reviewer: [], checker: [], coordinator: [], visible: [] },
        feedback: "",
        unfinished: [],
        seconds: 1,
        cost: 0.01,
        trace: undefined,
        resolution: undefined,
      },
    },
  };
}

test("pair time on successful working drafts and score final behavior even without a submission", () => {
  function arm(seconds: number, correct = true, submitted = true) {
    const result = outcome(correct, submitted ? "finished" : "time");
    return {
      first: {
        ...result,
        seconds,
        chargedSeconds: result.passed ? seconds : 300,
        reviews: [],
        clearedRepair: null,
      },
      next: [],
    };
  }
  const draft = { ...outcome(true), changes: { "pkg/model.py": "edited" } };
  const capture = { trial: 1, frozen: true, captured: true, partial: false };
  const working = { ...capture, draft, alone: arm(10), tenet: arm(8) };
  const answer = { edits: [], probe: "", read: [], search: [], next: "test" as const };
  const proposed = (ok: boolean) => ({
    ...working,
    draft: {
      ...draft,
      steps: [
        { turn: { answer, cost: 0 }, applied: ["pkg/model.py"], seconds: 1, example: { ok, output: "" } },
      ],
    },
  });
  expect(sessionReport([proposed(true), proposed(false)])).toContain("Planned test. Tenet slower on 0/1");
  const text = sessionReport([
    working,
    { ...working, tenet: arm(16) },
    { ...working, tenet: arm(20, false) },
    { ...working, trial: 2 },
    {
      ...working,
      draft: { ...outcome(false), changes: draft.changes },
      alone: arm(10, false),
      tenet: arm(30, true, false),
    },
    { ...working, draft: outcome(false), alone: arm(10, false) },
  ]);
  expect(text).toContain("slower on 1/2");
  expect(text).toContain("Median 2.0s, p90 6.0s");
  expect(text).toContain("Repairs 1, regressions 1");
  expect(text).toContain("Tenet verified 3/5. Median 16.0s, p90 300.0s");
  expect(text).toContain("1 passed checks without finishing");
  expect(text).toContain("20.0% longer");
});

test("count only measured waits and keep failed sessions in the denominator", () => {
  const draft = { ...outcome(false), changes: { "pkg/model.py": "edited" } };
  function trial(passed: boolean, waits: number[], calls: number) {
    const first = {
      ...outcome(true),
      passed,
      chargedSeconds: passed ? 40 : 300,
      reviews: Array.from({ length: calls }, (_, i) => ({
        seconds: 19,
        clear: passed || i === calls - 1,
        falseGreen: i < calls - 1,
        unfinished: !passed && i < calls - 1 ? ["The review covered a different tree."] : [],
        correct: !passed || i === calls - 1,
      })),
      steps: [
        ...waits.map((reviewWaitSeconds) => ({ seconds: 10, reviewWaitSeconds, applied: ["pkg/model.py"] })),
        { seconds: 4, applied: [] },
      ],
      clearedRepair: passed,
    };
    const arm = { first, next: [] };
    const partial = { trial: 1, frozen: false, captured: false, partial: true };
    return { ...partial, draft, alone: arm, tenet: arm };
  }
  const text = sessionReport([trial(true, [0], 1), trial(true, [8, 3], 2), trial(false, [13], 2)]);
  expect(text).toContain("2/3 first working repairs cleared immediately");
  expect(text).toContain("median 2, p90 unreached");
  expect(text).toContain("2/3 measured. Median 4.0s, p90 8.0s");
  expect(text).toContain("1/2 measured. Median 3.0s, p90 3.0s");
  expect(text).toContain("2/3 timed. Median 20.5s, p90 31.0s");
  expect(text).toContain("2/2 timed. Median 4.0s, p90 4.0s");
  expect(text).toContain("1 passed review but failed checks");
  expect(text).toContain("1 incomplete (1 exited 0)");
  expect(text).toContain("2 submitted next turn, 0 edited again");
});

test("rank waits after overlap and identify the last answer, even if a canceled copy ended later", () => {
  const call = { turn: 1, again: false, from: 0, to: 8000 };
  const reviewer = { model: "model", effort: "low", role: "review", contract: "package", calls: [call] };
  const trace = {
    started: "",
    branch: "",
    tree: "",
    files: 1,
    contracts: [{ id: "callers" }, { id: "package" }],
    agents: [
      reviewer,
      {
        ...reviewer,
        role: "check",
        contract: "callers",
        promptChars: { shared: 400, question: 50 },
        calls: [
          { ...call, to: 9001, error: "Canceled" },
          { ...call, from: 4000, to: 9000, again: true },
        ],
      },
    ],
  };
  const issue = {
    seconds: 10,
    clear: false,
    correct: false,
    unfinished: [],
    falseGreen: false,
    feedback: "3. Missed a caller\n   src/x.py:4\n   > run()",
    status: 1,
    trace,
  };
  const first = {
    ...outcome(true),
    openingWaitSeconds: 8.2,
    reviews: [
      {
        ...issue,
        seconds: 8.1,
        trace: {
          ...trace,
          files: 3,
          agents: [
            { ...reviewer, contract: "callers", files: ["x.py"], calls: [{ ...call, to: 7 }] },
            {
              ...reviewer,
              files: ["x.py", "y.py"],
              calls: [
                { ...call, to: 10, error: "Unavailable" },
                { ...call, from: 11, again: true },
              ],
            },
          ],
        },
        feedback: issue.feedback + "\n   callers · package\n   not · a-rule",
      },
      { ...issue, cliSeconds: 9.6 },
      { seconds: 24, clear: true, correct: true, unfinished: [], falseGreen: false },
    ],
    steps: [
      {
        reviewWaitSeconds: 9,
        applied: ["x.py"],
        seconds: 1,
        independent: false,
        probe: { ok: true, output: "" },
      },
      { reviewWaitSeconds: 4, applied: [], seconds: 20, independent: true, probe: { ok: true, output: "" } },
      { applied: [], seconds: 1 },
    ],
    seconds: 43.2,
    chargedSeconds: 43.2,
    clearedRepair: true,
  };
  const arm = { first, next: [] };
  const text = bundleReport([{ name: "stream", trial: 1, alone: arm, tenet: arm }]);
  expect(text).toContain("Last successful call in 2/3 timed reviews");
  expect(text).toContain("stream run 2: 9.0s wait, 10.0s review (9.6s CLI)");
  expect(text).toContain("check callers, turn 1, 450 initial characters");
  expect(text).toContain("Concurrent copies 1, retries after failure 1");
  expect(text).toContain("stream: 2/3 files under 2 rules");
  expect(text).toContain("Uncovered files on first review in 1/1 measured sessions");
  expect(text).toContain(
    "Scheduled test writing alongside 1/2 measured reviews. Median remaining wait 4.0s.",
  );
  expect(text).toContain("repeated issue 3, next review passed checks");
  expect(text).toContain("Issues credited to multiple rules: 1.");
  expect(text).toContain("open, callers + package");
  expect(text).toContain("stream run 3: 4.0s wait, 24.0s review. Last call unknown");
  expect(text.indexOf("stream run 2")).toBeLessThan(text.indexOf("stream run 3"));
});

test("show time spent after a correct pass alongside a failing test, including unfinished work", () => {
  const failure = { ok: false, output: "assertion failed" };
  const first = {
    ...outcome(false, "time"),
    reviews: [{ seconds: 6, clear: true, correct: true, falseGreen: false, unfinished: [] }],
    steps: [
      { seconds: 10, applied: ["a.py"] },
      { seconds: 6, applied: [], reviewWaitSeconds: 0, probe: failure, original: failure },
      { seconds: 12, applied: ["a.py"] },
    ],
    chargedSeconds: 300,
    clearedRepair: null,
  };
  const arm = { first, next: [] };
  const text = bundleReport([{ trial: 1, alone: arm, tenet: arm }]);
  expect(text).toContain("0 submitted next turn, 1 edited again");
  expect(text).toContain("1 failed a probe (1 also failed on the original)");
  expect(text).toContain("12.0s of 12.0s");
});

test("each follow-up starts from the first submission and a failed start still counts", () => {
  const first = { ...outcome(true), chargedSeconds: 5, reviews: [], clearedRepair: null };
  const solved = { request: "No change needed", alreadySolved: true };
  const requested = { request: "Extend the behavior", alreadySolved: false };
  const tenet = { first, next: [solved, { ...requested, result: first }] };
  const alone = {
    first: { ...first, passed: false, chargedSeconds: 300 },
    next: [{ ...solved, alreadySolved: false }, requested],
  };
  const retry = {
    first,
    next: [
      { ...solved, alreadySolved: false, result: first },
      { ...requested, result: { ...first, passed: false, chargedSeconds: 300 } },
    ],
  };
  const text = bundleReport([
    { trial: 1, alone, tenet },
    { trial: 2, alone: tenet, tenet: retry },
  ]);
  expect(text).toContain("Unaided completed 0/2 pairs. Median 600.0s");
  expect(text).toContain("Tenet completed 2/2 pairs. Median 7.5s, p90 10.0s");
  expect(text).toContain("$0.040");
  expect(text).toContain("Through follow-up. Tenet slower on 1/1. Median 5.0s");
});

test("a correction adds actual time and spending without overwriting the failed first submission", () => {
  const passed = { ...outcome(true), chargedSeconds: 5, reviews: [], clearedRepair: null };
  const missed = { ...passed, ...outcome(false), chargedSeconds: 300 };
  const firstTry = { first: passed, next: [] };
  const recovered = { first: missed, repair: passed, next: [] };
  const failed = { first: missed, repair: missed, next: [] };
  const text = bundleReport([
    { trial: 1, alone: recovered, tenet: firstTry },
    { trial: 1, alone: failed, tenet: firstTry },
  ]);
  expect(text).toContain("Unaided verified 0/2. Median 300.0s");
  expect(text).toContain("Median 305.0s, p90 600.0s. $0.080");
  expect(text).toContain("Through repair. Tenet slower on 0/1. Median -5.0s");

  const review = { seconds: 1, clear: true, correct: true, unfinished: [], falseGreen: false };
  const retry = {
    first: { ...missed, reviews: [{ ...review, correct: false, falseGreen: true }] },
    repair: { ...passed, reviews: [review] },
    next: [],
  };
  const report = bundleReport([{ trial: 1, alone: firstTry, tenet: retry }]);
  expect(report).toContain("Verified by run 1/2/3: 0/0/0 of 1");
  expect(report).toContain("Verified by run 1/2/3: 0/1/1 of 1");
});

test("count completed repairs, behavioral regressions, timeouts and missing reviews separately", () => {
  const fix = pair("fix", false, true);
  fix.assisted.seconds = 15;
  const regression = pair("regression", true, false);
  regression.draft = outcome(true);
  regression.assisted.checks.preserved = { ok: false, output: "failed" };
  regression.assisted.advice!.unfinished.push("review timed out");
  const expired = pair("expired", false, false);
  expired.repo = "example/two";
  expired.draft = outcome(false, "turns");
  expired.assisted = outcome(true, "time");
  const text = report([fix, regression, expired]);
  expect(text).toContain("Unfinished drafts 1/3");
  expect(text).toContain(
    "Tenet passed 1/3, 1 unfinished. Median 10.0s, p90 20.0s, $0.120 total, $0.120 per completion.",
  );
  expect(text).toContain(
    "Repaired 1/1 finished drafts that failed checks. Broke 1/1 passing drafts. Preservation checks failed on 1/3.",
  );
  expect(text).toContain("Checks passed on 2/3 including unfinished work.");
  expect(text).toContain("1 without review, 1 with unfinished reviews");
  expect(text).toContain("example/one  wins 1, losses 1, ties 0");
  expect(text).toContain("example/two  wins 0, losses 0, ties 1");
});

test("the exact two-sided sign test excludes ties and compares the prior review by name", () => {
  const pairs = Array.from({ length: 7 }, (_, i) => pair(String(i), false, i < 6));
  const prior = pairs.map((p) => ({ ...p, assisted: outcome(p.name === "6") })).reverse();
  const text = report(pairs, prior);
  expect(text).toContain("Tenet vs rules only (all)  wins 6, losses 0, ties 1. Two-sided sign test p=0.0313");
  expect(text).toContain("Tenet vs baseline (all)  wins 6, losses 1, ties 0. Two-sided sign test p=0.125");
  expect(report([pair("tie", false, false)])).toContain("No discordant pairs.");
});

test("separate completed reviews from different outcomes when neither author saw advice", () => {
  const reviewed = pair("reviewed", false, true);
  const empty = pair("empty", true, false);
  empty.assisted.advice = undefined;
  const incomplete = pair("incomplete", false, true);
  incomplete.assisted.advice!.unfinished.push("timeout");
  const priorTimeout = pair("priorTimeout", true, false);
  const pairs = [reviewed, empty, incomplete, priorTimeout];
  const prior = pairs.map((p) => pair(p.name, p.alone.passed, p.alone.passed));
  prior[1]!.assisted.advice = undefined;
  prior[3]!.assisted.advice!.unfinished.push("timeout");
  const text = report(pairs, prior);
  expect(text).toContain("Tenet vs rules only (all)  wins 2, losses 2, ties 0");
  expect(text).toContain("Review completed  wins 1, losses 1, ties 0");
  expect(text).toContain("Both reviews completed  wins 1, losses 0, ties 0");
  expect(text.match(/Neither author saw a review\s+wins 0, losses 1, ties 0/g)).toHaveLength(2);
});

test("reject unequal incident sets, duplicate names, changed inputs and different drafts", () => {
  const a = pair("a", true, false);
  const b = pair("b", false, false);
  expect(() => report([a, a])).toThrow("Duplicate");
  expect(() => report([a, b], [a])).toThrow("same incidents");
  expect(() => report([a, b], [b, b])).toThrow("same incidents");
  expect(() => report([a], [b])).toThrow("Different inputs");
  expect(() => report([a], [{ ...a, inputs: "new checks" }])).toThrow("Different inputs");
  expect(() => report([a], [{ ...a, alone: outcome(false) }])).toThrow("rules-only result");
  expect(() => report([a, { ...b, partial: true }])).toThrow("separately");
  const other = pair("a", true, true);
  other.draft.changes = { "pkg/model.py": "new" };
  expect(() => report([a], [other])).toThrow("Different inputs");
});
