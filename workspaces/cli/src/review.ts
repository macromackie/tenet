// Ask reviewers and check the findings and the author’s reasons.
import { isDeepStrictEqual } from "node:util";
import { checkedClaim, contains, settle, decide, record, unresolvedOriginal, issueOf } from "./findings.ts";
import type { Contract } from "./contracts.ts";
import type { Change, Snapshot } from "./git.ts";
import type { Measure } from "./measure.ts";
import type { Finding, Memory, Problem } from "./memory.ts";
import {
  CHECK,
  checkQuestion,
  type Claim,
  describeFile,
  digest,
  parts,
  REPLY,
  REVIEW,
  reviewQuestion,
  type Section,
} from "./question.ts";
import type { Answers, Reviewers, Unfinished } from "./reviewer.ts";

/** What one reviewer is asked: some of the changed files, against one contract. */
export type Task = {
  contract: Contract;
  files: Change[];
  sections: Section[];
  key: string;
  possibleMoves?: Finding[];
};
type Desk = {
  snapshot: Snapshot;
  changes?: string;
  measure: () => Promise<Measure>;
  memory: Memory;
  reviewers: Reviewers;
};
/** What the checker says about one finding. */
export type Verdict = Omit<Answers["check"]["findings"][number], "number">;

/** Reviews a change against one contract, in as many parts as it was split into. */
export async function reviewContract(tasks: Task[], desk: Desk): Promise<{ reused: boolean } | Unfinished> {
  const all = await Promise.all(tasks.map((task) => review(task, desk, tasks)));
  // A sibling reviewer can finish a repair after this assignment saved its answer.
  for (const [i, { key, contract }] of tasks.entries()) {
    const saved = desk.memory.answers[key];
    if (saved?.settled && "reused" in all[i]!) saved.fixes = desk.memory.fixes(contract.id, saved.settled);
  }
  const unfinished = all.find((one) => "unfinished" in one);
  return unfinished ?? { reused: all.every((one) => "reused" in one && one.reused) };
}

function assigned(task: Task, finding: Finding) {
  return (
    task.contract.id === finding.contract &&
    (task.files.some(({ path }) => path === finding.path) || task.possibleMoves?.includes(finding))
  );
}

/** Asks one reviewer, unless its earlier answer still holds, and has everything it finds checked together. */
async function review(task: Task, desk: Desk, tasks: Task[]): Promise<{ reused: boolean } | Unfinished> {
  const { contract, files, sections, key } = task;
  const { snapshot, measure, memory, reviewers } = desk;
  const here = memory.findings.filter((finding) => assigned(task, finding));
  const earlier = here.filter(({ state }) => state === "open" || state === "accepted");
  const history = here.filter(({ state }) => state === "fixed" || state === "disproved");
  const saved = memory.answers[key];
  const validate = (answer: Answers["review"], corrected: boolean, kept?: Answers["review"]) =>
    validateReview(answer, corrected, here, snapshot, files, kept);

  const settled =
    saved?.settled && saved.fixes === memory.fixes(contract.id, saved.settled) ? saved.settled : undefined;
  // During a repair the same issue can move to a file absent from this earlier tree.
  const byNumber = (number: number) =>
    memory.findings.find((one) => one.number === number && one.contract === contract.id);
  // A restored claim cannot settle a finding another reviewer now owns.
  function canRestore(number: number) {
    const finding = byNumber(number);
    return finding?.state === "fixed" && !tasks.some((other) => other !== task && assigned(other, finding));
  }
  if (
    settled?.length === earlier.length &&
    earlier.every((one) => one.review === key && settled.includes(one.number))
  )
    return { reused: true };
  // A pending decision can depend on a reason that changed while the same tree was away.
  const question = await reviewQuestion({ contract, files, measure }, earlier, snapshot, {
    changes: desk.changes ?? "",
    previous: history,
  });
  const pending = digest(question);
  const reused =
    saved !== undefined &&
    (settled
      ? !earlier.length && settled.length === saved.answer.problems.length && settled.every(canRestore)
      : saved.pending === pending && "answer" in validate(saved.answer, true));
  if (!reused) delete memory.answers[key];
  const reply = reused
    ? saved
    : await reviewers.ask({
        role: "review",
        instructions: REVIEW,
        sections,
        question,
        about: { contract: contract.id, files: files.map(({ path }) => path) },
        check: validate,
      });
  if ("unfinished" in reply) return reply;
  // Keep the review even if the checker is interrupted.
  if (!reused) memory.keep(key, { answer: reply.answer, pending });
  const claims = reply.answer.problems.map(({ earlier, why, ...proposed }): Claim => {
    const problem = withEvidence(proposed, snapshot);
    const previous = earlier === undefined ? undefined : byNumber(earlier);
    const claim: Claim = { problem };
    if (previous) claim.previous = previous;
    if (why) claim.why = why;
    return claim;
  });
  const verdicts = claims.length ? await check(claims, contract, desk, history) : [];
  if ("unfinished" in verdicts) return verdicts;

  settle(here, reply.answer.earlier ?? [], contract);
  const active = new Set(earlier.filter((one) => one.state === "accepted"));
  const problems: Answers["review"]["problems"] = [];
  const disputed = new Set<number>();
  for (const [at, { problem, previous }] of claims.entries()) {
    const verdict = verdicts[at]!;
    const current = verdict.stands ? checkedProblem(problem, verdict, snapshot) : problem;
    const { finding, unanswered } = record(memory, contract, current, verdict, previous);
    if (unanswered !== undefined) disputed.add(unanswered);
    if (!finding) continue;
    active.add(finding);
    problems.push(checkedClaim(current, finding, verdict));
  }
  if (disputed.size) {
    // A revision from this partial review no longer describes the previous tree.
    for (const finding of active) delete finding.review;
    delete memory.answers[key];
    memory.save();
    return {
      unfinished: `The new evidence did not settle ${previousIssues(disputed)}.`,
    };
  }
  for (const finding of active) finding.review = key;
  const numbers = Array.from(active, (one) => one.number);
  memory.keep(key, { answer: { problems }, settled: numbers, fixes: memory.fixes(contract.id, numbers) });
  memory.save();
  return { reused };
}

/** The coordinator can regroup findings after this answer. These numbers refer to the previous report. */
function previousIssues(numbers: Set<number>) {
  return `${numbers.size === 1 ? "issue" : "issues"} ${[...numbers].join(", ")} from the previous review`;
}

/** A restored change should bring back only the claim the checker verified. */
function checkedProblem({ path, quote }: Problem, verdict: Verdict, snapshot: Snapshot) {
  const checked: Problem = { path, quote, problem: verdict.goesWrong!, doneWhen: verdict.doneWhen! };
  if (verdict.title) checked.title = verdict.title;
  if (verdict.evidence) checked.evidence = verdict.evidence;
  return withEvidence(checked, snapshot);
}

/** Leave out a missing supporting quote without asking for another answer. */
function withEvidence({ evidence, ...claim }: Problem, snapshot: Snapshot): Problem {
  const helps =
    evidence &&
    (evidence.path !== claim.path ||
      (!contains(evidence.quote, claim.quote) && !contains(claim.quote, evidence.quote))) &&
    (contains(snapshot.read(evidence.path) ?? "", evidence.quote) ||
      contains(snapshot.readBase(evidence.path) ?? "", evidence.quote));
  return helps ? { ...claim, evidence } : claim;
}

/** Has a fresh agent decide whether each claim stands, all those about one contract together. */
async function check(
  claims: Claim[],
  contract: Contract,
  { snapshot, reviewers, changes }: Pick<Desk, "snapshot" | "reviewers" | "changes">,
  history: Finding[] = [],
): Promise<Verdict[] | Unfinished> {
  const paths = new Set(claims.flatMap(({ problem }) => [problem.path, problem.evidence?.path]));
  const files = snapshot.changes.filter(({ path }) => paths.has(path));
  const reply = await reviewers.ask({
    role: "check",
    instructions: claims[0]?.reason === undefined ? CHECK : REPLY,
    sections: parts(snapshot, files).flatMap((part) => part.sections),
    question: checkQuestion(contract, claims, history, snapshot, changes ?? ""),
    about: { contract: contract.id, problems: claims.map(({ problem }) => problem.problem) },
    check: (answer, _corrected, kept) => validateCheck(answer, claims, snapshot, kept),
  });
  if ("unfinished" in reply) return reply;
  return claims.map((_claim, at) => reply.answer.findings.find(({ number }) => number === at + 1)!);
}

function validateCheck(
  answer: Answers["check"],
  claims: Claim[],
  snapshot: Snapshot,
  kept?: Answers["check"],
) {
  const findings = withKept(answer.findings, kept?.findings);
  const { enter, reject, answered, invalid, correction } = decisions();
  const missing = new Set<string>();
  for (const verdict of findings) {
    const { number, stands, resolved, goesWrong, doneWhen, contradiction } = verdict;
    enter(number);
    const claim = claims[number - 1];
    if (!claim) {
      reject(number, `There is no finding ${number}. Remove it.`);
      continue;
    }
    if (contradiction && (!stands || !contains(snapshot.read(contradiction.path) ?? "", contradiction.quote)))
      reject(
        number,
        `For finding ${number}, include "contradiction" only if you can quote the exact code that refutes the author's reason. In that case set "stands" to true. Otherwise omit "contradiction".`,
      );
    if (unresolvedOriginal(claim.previous, verdict) && resolved === undefined)
      reject(
        number,
        `For finding ${number}, explain in "resolved" why the original open problem is gone or was mistaken. Give an empty string if it remains or you are unsure.`,
      );
    if (!verdict.why.trim()) reject(number, `Give the deciding evidence in "why" for finding ${number}.`);
    if (claim.reason !== undefined) {
      if (verdict.different)
        reject(
          number,
          `Judge only the original operation and obligation for finding ${number}. A different fault needs its own finding.`,
        );
      if (goesWrong === undefined && doneWhen === undefined && !verdict.title && !verdict.evidence) continue;
      if (contradiction)
        reject(
          number,
          `For finding ${number}, omit the report if the code refutes the reply. If the author disproved part, omit "contradiction" and report only what remains.`,
        );
      if (!stands)
        reject(
          number,
          `For finding ${number}, omit the report if the reason settles it. If part remains, set "stands" to true and report just that breach.`,
        );
    }
    if (!stands) continue;
    if (!goesWrong?.trim()) {
      missing.add("goesWrong");
      reject(number, `Give the checked consequence in "goesWrong" for finding ${number}.`);
    }
    if (!doneWhen?.trim()) {
      missing.add("doneWhen");
      reject(number, `Give the checked completion condition in "doneWhen" for finding ${number}.`);
    }
  }
  for (let number = 1; number <= claims.length; number++)
    if (!answered.has(number)) reject(number, `Give a verdict for finding ${number}.`);
  const retry = correction();
  if (!retry) return { answer: { findings } };
  const pending = new Set(
    claims.flatMap(({ previous }, i) => (previous && invalid.has(i + 1) ? [issueOf(previous)] : [])),
  );
  const detail = missing.size ? ` Missing ${[...missing].join(" and ")}.` : "";
  return {
    retry,
    unfinished: `The checker did not settle ${pending.size ? previousIssues(pending) : "every finding"}.${detail}`,
    keep: { findings: findings.filter(({ number }) => !invalid.has(number)) },
  };
}

/** A reviewer may repeat a decision verbatim when correcting a different one. */
function withKept<T>(current: T[] = [], kept: T[] = []) {
  return [...current, ...kept.filter((entry) => !current.some((other) => isDeepStrictEqual(entry, other)))];
}

/** A conflict invalidates both entries for that number. Independent decisions can stand. */
function decisions() {
  const wrong: string[] = [];
  const invalid = new Set<number>();
  const answered = new Set<number>();
  function reject(number: number | undefined, message: string) {
    if (number !== undefined) invalid.add(number);
    wrong.push(message);
  }
  function enter(number: number) {
    if (answered.has(number)) reject(number, `Answer finding ${number} only once.`);
    answered.add(number);
  }
  function correction() {
    if (wrong.length)
      return `${wrong.join("\n")}\nCall "verdict" again with just the missing or corrected entries. Other entries are saved.`;
  }
  return { enter, reject, answered, invalid, correction };
}

/** Every active finding needs exactly one decision before any of them can be closed. */
function validateReview(
  answer: Answers["review"],
  corrected: boolean,
  here: Finding[],
  snapshot: Snapshot,
  files: Change[],
  kept?: Answers["review"],
) {
  const problems = withKept(answer.problems, kept?.problems);
  const earlier = withKept(answer.earlier, kept?.earlier);
  const { enter, reject, answered, invalid, correction } = decisions();
  function link(number: number, why: string | undefined) {
    enter(number);
    const finding = here.find((one) => one.number === number && number > 0);
    if (!finding)
      reject(number, `There is no earlier finding ${number} here. Leave the link off new problems.`);
    if (!why?.trim()) reject(number, `Explain the current evidence for finding ${number} in "why".`);
    return finding;
  }
  function problemError(claim: Answers["review"]["problems"][number]) {
    const { path, quote, earlier, problem, doneWhen } = claim;
    const assigned = files.find((file) => file.path === path);
    if (!assigned)
      return `${path} is outside your assigned files. Put it in "evidence". For "path" and "quote", give the assigned file and the line that shows how the change fails. Drop the claim if no assigned change caused it.`;
    if (!problem.trim() || !doneWhen.trim()) return `Give the current problem and "doneWhen" for ${path}.`;
    // A changed rule can leave an existing route open. The checker decides whether the edit caused the breach.
    if (contains(snapshot.read(path) ?? "", quote)) return;
    const file = describeFile(assigned);
    if (contains(file, quote) || contains(snapshot.changedLines(path) ?? "", quote)) return;
    // After one correction, let the checker judge a new claim without passing on an invented line.
    if (corrected && earlier === undefined) {
      claim.quote = file;
      return;
    }
    return `This quote does not match ${path}: "${quote}". Copy an exact current or removed line, or quote "${file}" if the location itself breaks the rule.`;
  }
  const valid = problems.filter((problem) => {
    if (problem.earlier !== undefined) link(problem.earlier, problem.why);
    const error = problemError(problem);
    if (!error) return true;
    reject(problem.earlier, error);
    return false;
  });
  for (const { number, decision, why } of earlier) {
    const finding = link(number, why);
    if (!finding) continue;
    if (finding.state !== "open" && finding.state !== "accepted")
      reject(
        number,
        `Finding ${number} was already closed. Remove it from the "earlier" list. If it returned, link it in "problems".`,
      );
    else if (decision === "accepted" && finding.state !== "accepted")
      reject(
        number,
        `If finding ${number} remains, give the whole current problem with "earlier": ${number} and "why" in "problems".`,
      );
    else if (decision === "accepted" && !files.some(({ path }) => path === finding.path))
      reject(
        number,
        `Finding ${number} may have moved. If the same operation remains, give its current path and facts as a linked problem so the checker can verify the exception.`,
      );
  }
  for (const { number, state } of here) {
    if ((state === "open" || state === "accepted") && !answered.has(number))
      reject(
        number,
        `Answer ${state} finding ${number} in "earlier" or link a current problem to it by number.`,
      );
  }
  const retry = correction();
  if (!retry) return { answer: { problems, earlier } };
  const pending = new Set(
    here
      .filter((one) => (one.state === "open" || one.state === "accepted") && invalid.has(one.number))
      .map(issueOf),
  );
  return {
    retry,
    unfinished: pending.size
      ? `The reviewer did not settle ${previousIssues(pending)}.`
      : "The reviewer did not give a usable answer.",
    keep: {
      problems: valid.filter(({ earlier }) => earlier === undefined || !invalid.has(earlier)),
      earlier: earlier.filter(({ number }) => !invalid.has(number)),
    },
  };
}

/** Has the author's reasons against findings of one contract checked, and settles the findings by what comes of it. */
export async function judge(
  disputes: { finding: Finding; reason: string }[],
  contract: Contract,
  desk: Pick<Desk, "snapshot" | "memory" | "reviewers">,
): Promise<{ finding: Finding; verdict: Verdict | Unfinished }[]> {
  const claims = disputes.map(({ finding, reason }) => ({ problem: finding, reason }));
  const verdicts = await check(claims, contract, desk);
  if ("unfinished" in verdicts) return disputes.map(({ finding }) => ({ finding, verdict: verdicts }));
  const judged = disputes.map(({ finding, reason }, at) => {
    const verdict = verdicts[at]!;
    const correction = verdict.goesWrong ? checkedProblem(finding, verdict, desk.snapshot) : undefined;
    decide(desk.memory, finding, reason, verdict, correction);
    return { finding, verdict };
  });
  desk.memory.save();
  return judged;
}
