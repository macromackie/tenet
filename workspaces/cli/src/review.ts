// Ask reviewers and check the findings and the author’s reasons.
import { contains, isSame, settle, decide, record } from "./findings.ts";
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
export type Task = { contract: Contract; files: Change[]; sections: Section[]; key: string };
type Desk = { snapshot: Snapshot; measure: () => Promise<Measure>; memory: Memory; reviewers: Reviewers };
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
  { contract, files, sections, key }: Task,
  desk: Desk,
): Promise<{ reused: boolean } | Unfinished> {
  const { snapshot, measure, memory, reviewers } = desk;
  const here = memory.findings.filter(
    ({ contract: id, path }) => id === contract.id && files.some((file) => path === file.path),
  );
  const earlier = here.filter(({ state }) => state === "open" || state === "accepted");
  const open = earlier.filter(({ state }) => state === "open");
  const wrong = (answer: Answers["review"], corrected: boolean) =>
    wrongWith(answer, corrected, open, snapshot, files);
  const ask = async () => {
    const view = { contract, files, measure };
    return reviewers.ask({
      role: "review",
      instructions: REVIEW,
      sections,
      question: await reviewQuestion(view, earlier, snapshot),
      about: { contract: contract.id, files: files.map(({ path }) => path) },
      check: wrong,
    });
  };

  const saved = memory.answers[key];
  const reused = saved !== undefined && !wrong(saved.answer, true);
  const reply = reused ? saved : await ask();
  if ("unfinished" in reply) return reply;
  // Kept before anything is checked, so that no problem is lost when this run is cut short.
  memory.keep(key, reply);

  const { problems, earlier: settled = [] } = reply.answer;
  settle(here, settled, contract);
  const standing = await prove(problems, contract, desk);
  if ("unfinished" in standing) return standing;
  const answer = { ...reply.answer, problems: problems.filter((problem) => standing.has(problem)) };
  memory.keep(key, { answer });
  memory.save();
  return { reused };
}

/** Which of these problems stand. The checker tries to disprove the ones that are not known already. */
async function prove(
  problems: Problem[],
  contract: Contract,
  { snapshot, memory, reviewers }: Desk,
): Promise<Set<Problem> | Unfinished> {
  // Once a finding is settled, only the same words mean the same problem. Another one can come up on a line that reads the same,
  // and the checker is shown the accepted reasons. A reviewer that repeats what it was shown may quote another line of it.
  const findSame = (problem: Problem) =>
    memory.findings.find(
      (known) =>
        known.contract === contract.id &&
        known.path === problem.path &&
        known.state !== "disproved" &&
        (known.state !== "fixed" || isSame(known, problem)) &&
        ((known.proposal ?? known.problem) === problem.problem ||
          (known.state === "open" && isSame(known, problem))),
    );
  const standing = new Set<Problem>();
  const fresh: Problem[] = [];
  for (const problem of problems) {
    const same = findSame(problem);
    if (same && same.state !== "fixed") standing.add(problem);
    else fresh.push(problem);
  }
  const claims = fresh.map((problem) => ({ problem: withEvidence(problem, snapshot) }));
  const verdicts =
    reviewers.secondLooks && claims.length > 0
      ? await check(claims, contract, { snapshot, memory, reviewers })
      : [];
  if ("unfinished" in verdicts) return verdicts;
  for (const [at, { problem }] of claims.entries()) {
    const verdict = verdicts[at];
    const stands = verdict?.stands ?? true;
    if (stands) standing.add(fresh[at]!);
    // Two reviewers can report the same line, and only one of them is needed.
    const previous = findSame(problem);
    if (previous && previous.state !== "fixed") continue;
    record(memory, contract, problem, verdict, previous);
  }
  return standing;
}

/** Evidence only helps to see the problem. When it is not in the code it is left out, which is quicker than asking for it again. */
function withEvidence({ evidence, ...claim }: Problem, snapshot: Snapshot): Problem {
  const helps =
    evidence &&
    !isSame(evidence, claim) &&
    contains(`${snapshot.read(evidence.path)}\n${snapshot.readBase(evidence.path)}`, evidence.quote);
  return helps ? { ...claim, evidence } : claim;
}

/** Has a fresh agent decide whether each claim stands, all those about one contract together. */
async function check(
  claims: Claim[],
  contract: Contract,
  { snapshot, memory, reviewers }: Pick<Desk, "snapshot" | "memory" | "reviewers">,
): Promise<Verdict[] | Unfinished> {
  const before = memory.findings.filter(
    ({ contract: id, state }) => id === contract.id && state === "accepted",
  );
  const paths = new Set(claims.flatMap(({ problem }) => [problem.path, problem.evidence?.path]));
  const files = snapshot.changes.filter(({ path }) => paths.has(path));
  const reply = await reviewers.ask({
    role: "check",
    instructions: CHECK,
    sections: parts(snapshot, files).flatMap((part) => part.sections),
    question: checkQuestion(contract, claims, before),
    about: { contract: contract.id, problems: claims.map(({ problem }) => problem.problem) },
    check: ({ findings }) => {
      const missing = claims.flatMap((_claim, at) =>
        findings.some(({ number }) => number === at + 1) ? [] : [at + 1],
      );
      const errors = findings.flatMap(({ stands, contradiction }) =>
        stands && contradiction && !contains(snapshot.read(contradiction.path) ?? "", contradiction.quote)
          ? [
              `This is not in ${contradiction.path}: "${contradiction.quote}". Copy the line exactly. If no code contradicts the reason and it does explain why the contract need not hold, the finding does not stand.`,
            ]
          : [],
      );
      for (const { number, stands, doneWhen } of findings) {
        if (stands && claims[number - 1]?.reason === undefined && !doneWhen?.trim())
          errors.push(`Give the checked completion condition in "doneWhen" for finding ${number}.`);
      }
      if (missing.length > 0) errors.push(`Say whether these findings stand too: ${missing.join(", ")}.`);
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
  open: Finding[],
  snapshot: Snapshot,
  files: Change[],
): string | undefined {
  const wrong = problems.flatMap(({ path, quote }) => {
    if (!files.some((file) => file.path === path))
      return [path + " is outside your assigned files. Report only problems they cause."];
    const changed = quotable(path, snapshot);
    if (!changed) return [`${path} is not in the change. Give the changed file that causes the problem.`];
    // Whoever misquotes the change twice can still have a point. The checker decides about that.
    if (corrected || contains(changed, quote)) return [];
    return [
      `This is not an added or removed line of ${path}: "${quote}". Copy one exactly, or drop the problem if the change did not cause it. If the problem is the file itself, such as where it is, quote "${changed.split("\n")[0]}".`,
    ];
  });
  for (const { number, fixed, quote } of earlier) {
    const finding = open.find((one) => one.number === number);
    if (!finding || fixed) continue;
    if (!contains(quotable(finding.path, snapshot) ?? "", quote ?? finding.quote))
      wrong.push(
        `Finding ${number} quotes a line no longer in the change to ${finding.path}. Check the current code. If the problem remains, supply its current changed line in "quote". Otherwise say it is fixed.`,
      );
  }
  const missing = open.filter(
    (finding) =>
      !earlier.some(({ number }) => number === finding.number) &&
      !problems.some((problem) => isSame(finding, problem)),
  );
  if (missing.length > 0)
    wrong.push(
      `Say in "earlier" whether these are fixed: ${missing.map(({ number }) => number).join(", ")}.`,
    );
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
