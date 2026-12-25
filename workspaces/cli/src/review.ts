// Ask reviewers and check the findings and the author’s reasons.
import { isDeepStrictEqual } from "node:util";
import { contains, settle, decide, record, unresolvedOriginal, issueOf } from "./findings.ts";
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

  // A later fix can reveal a breach we missed on this tree. Only known claims get a direct recheck.
  const fixes = (known: number[]) =>
    digest(here.filter((one) => one.state === "fixed" && !known.includes(one.number)));
  const settled = saved?.settled && saved.fixes === fixes(saved.settled) ? saved.settled : undefined;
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
  for (const [at, { problem, previous, why }] of claims.entries()) {
    const { finding, unanswered } = record(memory, contract, problem, verdicts[at]!, previous);
    if (unanswered !== undefined) disputed.add(unanswered);
    if (!finding) continue;
    active.add(finding);
    problems.push({ ...problem, earlier: finding.number, ...(why ? { why } : {}) });
  }
  if (disputed.size) {
    // A revision from this partial review no longer describes the previous tree.
    for (const finding of active) delete finding.review;
    delete memory.answers[key];
    memory.save();
    return {
      unfinished: `The new evidence did not settle ${previousIssues(disputed)}. Run the review again.`,
    };
  }
  for (const finding of active) finding.review = key;
  const numbers = Array.from(active, (one) => one.number);
  memory.keep(key, { answer: { problems }, settled: numbers, fixes: fixes(numbers) });
  memory.save();
  return { reused };
}

/** The coordinator can regroup findings after this answer. These numbers refer to the previous report. */
function previousIssues(numbers: Set<number>) {
  return `${numbers.size === 1 ? "issue" : "issues"} ${[...numbers].join(", ")} from the previous review`;
}

/** Evidence only helps to see the problem. When it is not in the code it is left out, which is quicker than asking for it again. */
function withEvidence({ evidence, ...claim }: Problem, snapshot: Snapshot): Problem {
  const helps =
    evidence &&
    (evidence.path !== claim.path ||
      (!contains(evidence.quote, claim.quote) && !contains(claim.quote, evidence.quote))) &&
    contains(`${snapshot.read(evidence.path)}\n${snapshot.readBase(evidence.path)}`, evidence.quote);
  return helps ? { ...claim, evidence } : claim;
}

/** Has a fresh agent decide whether each claim stands, all those about one contract together. */
async function check(
  claims: Claim[],
  contract: Contract,
  { snapshot, reviewers }: Pick<Desk, "snapshot" | "reviewers">,
  history: Finding[] = [],
): Promise<Verdict[] | Unfinished> {
  const paths = new Set(claims.flatMap(({ problem }) => [problem.path, problem.evidence?.path]));
  const files = snapshot.changes.filter(({ path }) => paths.has(path));
  const reply = await reviewers.ask({
    role: "check",
    instructions: CHECK,
    sections: parts(snapshot, files).flatMap((part) => part.sections),
    question: checkQuestion(contract, claims, history),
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
    if (stands && contradiction && !contains(snapshot.read(contradiction.path) ?? "", contradiction.quote))
      reject(
        number,
        `For finding ${number} this is not in ${contradiction.path}: "${contradiction.quote}". Copy the line exactly. If no code contradicts the reason and it explains why the contract need not hold, the finding does not stand.`,
      );
    if (unresolvedOriginal(claim.previous, verdict) && resolved === undefined)
      reject(
        number,
        `For finding ${number}, explain in "resolved" why the original open problem is gone or was mistaken. Give an empty string if it remains or you are unsure.`,
      );
    if (!stands || claim.reason !== undefined) continue;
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
    unfinished: `The checker did not settle ${pending.size ? previousIssues(pending) : "every finding"}.${detail} Run the review again.`,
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
  function problemError({ path, quote, earlier, problem, doneWhen }: Answers["review"]["problems"][number]) {
    if (!files.some((file) => file.path === path))
      return `${path} is outside your assigned files. Put it in "evidence". For "path" and "quote", give the assigned file and the added or removed line that caused the failure. Drop the claim if no assigned change caused it.`;
    const changed = quotable(path, snapshot);
    if (!changed) return `${path} is not in the change. Give the changed file that causes the problem.`;
    if (!problem.trim() || !doneWhen.trim()) return `Give the current problem and "doneWhen" for ${path}.`;
    // The checker can investigate a misquoted new claim. A revision must supply current evidence.
    if ((corrected && earlier === undefined) || contains(changed, quote)) return;
    return `This is not an added or removed line of ${path}: "${quote}". Copy one exactly, or drop the problem if the change did not cause it. If the problem is the file itself, such as where it is, quote "${changed.split("\n")[0]}".`;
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
        `Finding ${number} was already closed. Only link it to a current problem if it returned.`,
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
  const pending = new Set(here.filter((one) => one.number > 0 && invalid.has(one.number)).map(issueOf));
  return {
    retry,
    unfinished: pending.size
      ? `The reviewer did not settle ${previousIssues(pending)}. Run the review again.`
      : "The reviewer did not give a usable answer. Run the review again.",
    keep: {
      problems: valid.filter(({ earlier }) => earlier === undefined || !invalid.has(earlier)),
      earlier: earlier.filter(({ number }) => !invalid.has(number)),
    },
  };
}

/** What a finding can quote of a changed file: its line in the list of files, then every added and removed line. */
function quotable(path: string, snapshot: Snapshot): string | undefined {
  const change = snapshot.changes.find((one) => one.path === path);
  return change && `${describeFile(change)}\n${snapshot.changedLines(path)}`;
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
    decide(finding, reason, verdict);
    return { finding, verdict };
  });
  desk.memory.save();
  return judged;
}
