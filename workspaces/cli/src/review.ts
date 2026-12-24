// Ask reviewers and check the findings and the author’s reasons.
import { contains, settle, decide, record, unresolvedOriginal } from "./findings.ts";
import type { Contract } from "./contracts.ts";
import type { Change, Snapshot } from "./git.ts";
import type { Measure } from "./measure.ts";
import type { Finding, Memory, Problem } from "./memory.ts";
import {
  CHECK,
  checkQuestion,
  type Claim,
  describeFile,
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
  const all = await Promise.all(tasks.map((task) => review(task, desk)));
  const unfinished = all.find((one) => "unfinished" in one);
  return unfinished ?? { reused: all.every((one) => "reused" in one && one.reused) };
}

/** Asks one reviewer, unless its earlier answer still holds, and has everything it finds checked together. */
async function review(
  { contract, files, sections, key, possibleMoves = [] }: Task,
  desk: Desk,
): Promise<{ reused: boolean } | Unfinished> {
  const { snapshot, measure, memory, reviewers } = desk;
  const here = memory.findings.filter(
    ({ contract: id, path }) => id === contract.id && files.some((file) => path === file.path),
  );
  here.push(...possibleMoves);
  const earlier = here.filter(({ state }) => state === "open" || state === "accepted");
  const previous = here.filter(({ state }) => state === "fixed" || state === "disproved");
  const saved = memory.answers[key];
  const wrong = (answer: Answers["review"], corrected: boolean) =>
    wrongWith(answer, corrected, here, snapshot, files);

  // An exact repeat needs no calls. On a restored tree the old claims can be checked again by number.
  const settled = saved?.settled;
  // During a repair the same issue can move to a file absent from this earlier tree.
  const byNumber = (number: number) =>
    memory.findings.find((one) => one.number === number && one.contract === contract.id);
  if (
    settled?.length === earlier.length &&
    earlier.every((one) => one.review === key && settled.includes(one.number))
  )
    return { reused: true };
  const reused =
    saved !== undefined &&
    (settled
      ? !earlier.length &&
        settled.length === saved.answer.problems.length &&
        settled.every((number) => byNumber(number)?.state === "fixed")
      : !wrong(saved.answer, true));
  if (!reused) delete memory.answers[key];
  const reply = reused
    ? saved
    : await reviewers.ask({
        role: "review",
        instructions: REVIEW,
        sections,
        question: await reviewQuestion({ contract, files, measure }, earlier, snapshot, {
          changes: desk.changes ?? "",
          previous,
        }),
        about: { contract: contract.id, files: files.map(({ path }) => path) },
        check: wrong,
      });
  if ("unfinished" in reply) return reply;
  // Keep the review even if the checker is interrupted.
  memory.keep(key, reply);
  const claims = reply.answer.problems.map(({ earlier, why, ...proposed }): Claim => {
    const problem = withEvidence(proposed, snapshot);
    const previous = earlier === undefined ? undefined : byNumber(earlier);
    if (!previous) return { problem };
    return { problem, previous, why: why ?? "The same change is back." };
  });
  const verdicts = claims.length ? await check(claims, contract, desk) : [];
  if ("unfinished" in verdicts) return verdicts;

  settle(here, reply.answer.earlier ?? [], contract);
  const active = new Set(earlier.filter((one) => one.state === "accepted"));
  const problems: Answers["review"]["problems"] = [];
  const disputed: number[] = [];
  for (const [at, { problem, previous }] of claims.entries()) {
    const { finding, unanswered } = record(memory, contract, problem, verdicts[at]!, previous);
    if (unanswered !== undefined) disputed.push(unanswered);
    if (!finding) continue;
    active.add(finding);
    problems.push({ ...problem, earlier: finding.number });
  }
  if (disputed.length) {
    delete memory.answers[key];
    memory.save();
    return {
      unfinished: `The new evidence did not settle earlier findings ${disputed.join(", ")}. Run the review again to recheck them.`,
    };
  }
  for (const finding of active) finding.review = key;
  memory.keep(key, { answer: { problems }, settled: Array.from(active, (one) => one.number) });
  memory.save();
  return { reused };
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
): Promise<Verdict[] | Unfinished> {
  const paths = new Set(claims.flatMap(({ problem }) => [problem.path, problem.evidence?.path]));
  const files = snapshot.changes.filter(({ path }) => paths.has(path));
  const reply = await reviewers.ask({
    role: "check",
    instructions: CHECK,
    sections: parts(snapshot, files).flatMap((part) => part.sections),
    question: checkQuestion(contract, claims),
    about: { contract: contract.id, problems: claims.map(({ problem }) => problem.problem) },
    check: ({ findings }) => {
      const numbers = new Set(findings.map((finding) => finding.number));
      if (findings.length !== claims.length || claims.some((_, i) => !numbers.has(i + 1)))
        return `Give one verdict for each finding from 1 to ${claims.length}, using each number exactly once.`;
      const errors = findings.flatMap(({ stands, contradiction }) =>
        stands && contradiction && !contains(snapshot.read(contradiction.path) ?? "", contradiction.quote)
          ? [
              `This is not in ${contradiction.path}: "${contradiction.quote}". Copy the line exactly. If no code contradicts the reason and it does explain why the contract need not hold, the finding does not stand.`,
            ]
          : [],
      );
      for (const verdict of findings) {
        const { number, stands, resolved, goesWrong, doneWhen } = verdict;
        const claim = claims[number - 1]!;
        if (unresolvedOriginal(claim.previous, verdict) && resolved === undefined)
          errors.push(
            `For finding ${number}, explain in "resolved" why the original open problem is gone or was mistaken. Give an empty string if it remains or you are unsure.`,
          );
        if (!stands || claim.reason !== undefined) continue;
        if (!goesWrong?.trim())
          errors.push(`Give the checked consequence in "goesWrong" for finding ${number}.`);
        if (!doneWhen?.trim())
          errors.push(`Give the checked completion condition in "doneWhen" for finding ${number}.`);
      }
      return errors.join("\n") || undefined;
    },
  });
  if ("unfinished" in reply) return reply;
  return claims.map((_claim, at) => reply.answer.findings.find(({ number }) => number === at + 1)!);
}

/** What a reviewer has to correct: quotes that are not in the code, and earlier findings it said nothing about. */
function wrongWith(
  { problems, earlier = [] }: Answers["review"],
  corrected: boolean,
  here: Finding[],
  snapshot: Snapshot,
  files: Change[],
): string | undefined {
  const wrong = problems.flatMap(({ path, quote, earlier, problem, doneWhen }) => {
    if (!files.some((file) => file.path === path))
      return [path + " is outside your assigned files. Report only problems they cause."];
    const changed = quotable(path, snapshot);
    if (!changed) return [`${path} is not in the change. Give the changed file that causes the problem.`];
    if (!problem.trim() || !doneWhen.trim()) return [`Give the current problem and "doneWhen" for ${path}.`];
    // The checker can investigate a misquoted new claim. A revision must supply current evidence.
    if ((corrected && earlier === undefined) || contains(changed, quote)) return [];
    return [
      `This is not an added or removed line of ${path}: "${quote}". Copy one exactly, or drop the problem if the change did not cause it. If the problem is the file itself, such as where it is, quote "${changed.split("\n")[0]}".`,
    ];
  });
  const answered = new Set<number>();
  function answer(number: number, why: string | undefined) {
    const finding = here.find((one) => one.number === number && number > 0);
    if (!finding) wrong.push(`There is no earlier finding ${number} here. Leave the link off new problems.`);
    if (answered.has(number))
      wrong.push(`Answer finding ${number} only once, in "earlier" or in "problems".`);
    if (!why?.trim()) wrong.push(`Explain the current evidence for finding ${number} in "why".`);
    answered.add(number);
    return finding;
  }
  for (const { earlier: number, why } of problems) {
    if (number !== undefined) answer(number, why);
  }
  for (const { number, fixed, why } of earlier) {
    const finding = answer(number, why);
    if (!fixed && finding?.state !== "accepted")
      wrong.push(
        `If finding ${number} remains, give the whole current problem with "earlier": ${number} and "why" in "problems".`,
      );
    else if (!fixed && !files.some(({ path }) => path === finding?.path))
      wrong.push(
        `Finding ${number} may have moved. If the same operation remains, give its current path and facts as a linked problem so the checker can verify the exception.`,
      );
  }
  for (const { number, state } of here) {
    if ((state === "open" || state === "accepted") && !answered.has(number))
      wrong.push(`Answer ${state} finding ${number} in "earlier" or link a current problem to it by number.`);
  }
  return wrong.length > 0
    ? `${wrong.join("\n")}\nCorrect this and call "verdict" again with your whole answer.`
    : undefined;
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
