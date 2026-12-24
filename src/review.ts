// Asking reviewers, and having what they find and what the author disputes checked.
import type { Contract } from "./contracts.ts";
import type { Change, Snapshot } from "./git.ts";
import type { Measure } from "./measure.ts";
import type { Finding, Memory, Problem, Quote } from "./memory.ts";
import {
  CHECK,
  checkQuestion,
  type Claim,
  describeFile,
  digest,
  look,
  lookAhead,
  type Lookup,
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
    wrongWith(answer, corrected, open, snapshot);
  const ask = async () => {
    const view = { contract, files, measure };
    const shown = await lookAhead(view, snapshot);
    const reply = await reviewers.ask({
      role: "review",
      instructions: REVIEW,
      sections,
      question: await reviewQuestion(view, earlier, shown.text),
      about: { contract: contract.id, files: files.map(({ path }) => path) },
      check: wrong,
    });
    return "unfinished" in reply ? reply : { ...reply, lookups: [...shown.lookups, ...reply.lookups] };
  };

  const saved = memory.answers[key];
  const reused =
    saved !== undefined &&
    !wrong(saved.answer, true) &&
    (saved.tree === snapshot.tree || (await stillTrue(saved.lookups, snapshot)));
  const reply = reused ? saved : await ask();
  if ("unfinished" in reply) return reply;
  // Kept before anything is checked, so that no problem is lost when this run is cut short.
  memory.keep(key, { ...reply, tree: snapshot.tree });

  const { problems, earlier: settled = [] } = reply.answer;
  for (const { number, fixed } of settled) {
    const finding = here.find((one) => one.number === number);
    if (finding?.state === "fixed" && !fixed) memory.reopen(finding);
    if (finding?.state !== "open" || !fixed) continue;
    finding.state = "fixed";
    if (finding.rule !== digest(contract.text))
      finding.note = "it is fixed under the new wording of its contract";
  }
  const standing = await prove(problems, contract, desk);
  if ("unfinished" in standing) return standing;
  const answer = { ...reply.answer, problems: problems.filter((problem) => standing.has(problem)) };
  memory.keep(key, { ...reply, answer, tree: snapshot.tree });
  memory.save();
  return { reused };
}

async function stillTrue(lookups: Lookup[], snapshot: Snapshot): Promise<boolean> {
  const same = await Promise.all(lookups.map(async (one) => digest(await look(snapshot, one)) === one.saw));
  return !same.includes(false);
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
        (known.problem === problem.problem || (known.state === "open" && isSame(known, problem))),
    );
  const standing = new Set<Problem>();
  const fresh: Problem[] = [];
  for (const problem of problems) {
    const same = findSame(problem);
    if (same?.state === "fixed") memory.reopen(same);
    if (same) standing.add(problem);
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
    if (findSame(problem)) continue;
    const finding = { ...problem, contract: contract.id, rule: digest(contract.text) };
    if (stands) memory.add({ ...finding, state: "open", confirmed: verdict !== undefined });
    else memory.add({ ...finding, state: "disproved", confirmed: false, note: verdict!.why });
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
      const misquoted = findings.flatMap(({ stands, contradiction }) =>
        stands && contradiction && !contains(snapshot.read(contradiction.path) ?? "", contradiction.quote)
          ? [
              `This is not in ${contradiction.path}: "${contradiction.quote}". Copy the line exactly. If no code contradicts the reason and it does explain why the contract need not hold, the finding does not stand.`,
            ]
          : [],
      );
      if (missing.length > 0) misquoted.push(`Say whether these findings stand too: ${missing.join(", ")}.`);
      return misquoted.join("\n") || undefined;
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
): string | undefined {
  const wrong = problems.flatMap(({ path, quote }) => {
    const changed = quotable(path, snapshot);
    if (!changed) return [`${path} is not in the change. Give the changed file that causes the problem.`];
    // Whoever misquotes the change twice can still have a point. The checker decides about that.
    if (corrected || contains(changed, quote)) return [];
    return [
      `This is not an added or removed line of ${path}: "${quote}". Copy one exactly, or drop the problem if the change did not cause it. If the problem is the file itself, such as where it is, quote "${changed.split("\n")[0]}".`,
    ];
  });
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

/** Two reports about the same place, even if one quotes a little more of it. */
function isSame(a: Quote, b: Quote): boolean {
  return a.path === b.path && (contains(a.quote, b.quote) || contains(b.quote, a.quote));
}

const squash = (text: string) => text.replaceAll(/\s+/g, " ").trim();
/** Whether a quote is in a text, however either of them is spaced. */
export const contains = (text: string, quote: string) =>
  squash(quote) !== "" && squash(text).includes(squash(quote));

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
    const { stands, checked = false, why, contradiction } = verdict;
    const proof = contradiction ? ` See ${contradiction.path}: ${contradiction.quote.trim()}` : "";
    if (stands) (finding.refused ??= []).push({ reason, why: why + proof });
    else Object.assign(finding, { state: "accepted", reason, checked });
    return { finding, verdict };
  });
  desk.memory.save();
  return judged;
}
