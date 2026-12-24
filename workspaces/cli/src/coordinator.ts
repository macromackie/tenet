// The one agent that whoever runs Tenet talks to. It puts findings together and hears replies, but it never judges: the checker
// decides about every finding and every reason.
import type { Contract } from "./contracts.ts";
import type { Snapshot } from "./git.ts";
import { describeProblem, digest } from "./question.ts";
import type { Arranged, Compared, Finding, Memory } from "./memory.ts";
import { judge, type Verdict } from "./review.ts";
import type { Reviewers, Unfinished } from "./reviewer.ts";

const ARRANGE = `Several reviewers each checked one change against one contract, and none of them saw what the others found. You put their findings together before the author of the change reads them.

Make a group in two cases only:
- One edit settles all of its findings, because they are the same problem seen by different contracts.
- Doing what one finding asks would undo or break what another one asks.

For each group, give a short title, describe the problem once and give the one thing to do that keeps every contract involved. Keep the cause, consequence and order of operations each checker verified. Give one testable outcome that preserves working behavior. Add no new requirements. Leave out every finding that stands alone. Most do.

Under "worst", list the findings that would do the most harm if they stayed, to the people who use or run this software or to their data. Put the worst first, name five at most, and leave it out when nobody but the next reader of the code would notice. Finish by calling "verdict".`;

const HEAR = `You speak for the reviewers of a change. Each finding below says how the change breaks a contract, and the author of the change has written back. Sort what they wrote:

- The number is an issue number. Several findings can share one issue. When the author explains an exception, put the issue number and their reason under "reasons" once for the entire issue. Keep their words, include everything they said that bears on it, and add nothing. Someone else decides whether the reason holds, so do not say what you think of it. If one reason covers several issues, list each issue once.
- Answer what they ask, under "answer", in one to three plain sentences. Use "search" and "read" first if the answer is in the code. If two findings pull in different directions, say what would settle both.
- Leave "answer" empty when they ask nothing. Do not mention a finding that they did not ask about, or that they say is fixed.

The findings are from before the latest edits, and their reviewers are reading the new code right now. The author sees what they decide beside your answer. So do not say whether something is fixed, still open, or keeps a contract. Say what the contract asks for and what the code does. You cannot accept a finding or change a contract either.

A finding is settled in one of three ways: the code changes, the author gives a reason why the contract need not hold here, or the contract itself gets a line under "Exceptions" because the reason holds elsewhere too. Finish by calling "verdict".`;

const COMPARE = `These are the contracts of one codebase. Each is given to its own reviewer, and someone who changes the code has to keep all of them.

Report only what would make trouble for that person. Usually there is nothing, and an empty list is a good answer:
- Two contracts that cannot both be kept for some piece of code. Name the code.
- Two contracts with nearly the same rule, so that almost every problem with one would be reported again for the other. Say which one should keep it. Contracts that agree where they meet are fine, and so is a line under "Exceptions" that repeats a part of another contract.

Some contracts may be about how contracts are written. Whether the others keep those is not your question.

Finish by calling "verdict".`;

/** Findings to settle with one edit, described once. Most hold a single finding. */
export type Item = { title?: string; findings: Finding[]; problem: string; doneWhen: string };
export type Heard = {
  judged: { finding: Finding; verdict: Verdict | Unfinished }[];
  answer: string;
};

export type Clash = Compared["clashes"][number];

type Desk = { snapshot: Snapshot; contracts: Contract[]; memory: Memory; reviewers: Reviewers };

/** Puts open findings together, so that nobody reads one problem twice or is told to do two things that exclude each other. */
export async function arrange(
  open: Finding[],
  { contracts, memory, reviewers }: Desk,
): Promise<Item[] | Unfinished> {
  const key = digest(ARRANGE, rules(contracts, open), list(open));
  if (open.length > 1 && reviewers.secondLooks && memory.arranged.key !== key) {
    const question = `${rules(contracts, open)}\n\n${list(open)}`;
    const reply = await reviewers.ask({ role: "arrange", instructions: ARRANGE, question });
    if ("unfinished" in reply) return reply;
    memory.arranged = { key, ...reply.answer };
  }
  return items(open, memory.arranged);
}

/** Every open finding once, the worst first. */
export function items(all: Finding[], { groups, worst = [] }: Arranged): Item[] {
  const rank = ({ number }: Finding) => worst.toReversed().indexOf(number);
  const open = all.toSorted((a, b) => rank(b) - rank(a));
  const left = new Set(open);
  return open.flatMap((finding) => {
    if (!left.has(finding)) return [];
    const group = groups.find(({ numbers }) => numbers.includes(finding.number));
    const findings = [...left].filter((one) => one === finding || group?.numbers.includes(one.number));
    for (const one of findings) left.delete(one);
    const { title, problem, doneWhen } = group && findings.length > 1 ? group : finding;
    return [{ findings, ...(title ? { title } : {}), problem, doneWhen }];
  });
}

export const issueOf = (finding: Finding) => finding.issue ?? finding.number;

/** Keep reply numbers stable when a group loses a member or changes priority. */
export function numberIssues(open: Item[], history: Finding[]) {
  let next = Math.max(0, ...history.map((f) => f.issue ?? 0));
  const taken = new Set<number>();
  for (const item of open) {
    const previous = item.findings.find((f) => f.issue && !taken.has(f.issue));
    const number = previous?.issue ?? ++next;
    taken.add(number);
    for (const finding of item.findings) finding.issue = number;
  }
}

/** Sorts what the author wrote into reasons and the rest, and has the checker judge every reason. */
export async function hear(words: string, open: Finding[], desk: Desk): Promise<Heard | Unfinished> {
  const { contracts, memory, reviewers } = desk;

  const visible = open.map((finding) => ({ ...finding, number: issueOf(finding) }));
  const sorted = reviewers.secondLooks ? await sort(words, visible, desk) : sortByNumber(words, visible);
  if ("unfinished" in sorted) return sorted;
  const { reasons, answer } = sorted;
  const disputes = open.flatMap((finding) => {
    const reason = reasons.find((r) => r.number === issueOf(finding))?.reason;
    return reason ? [{ finding, reason }] : [];
  });
  const disputed = contracts.flatMap((contract) => {
    const mine = disputes.filter(({ finding }) => finding.contract === contract.id);
    return mine.length > 0 ? [judge(mine, contract, desk)] : [];
  });
  const judged = await Promise.all(disputed);
  if (reviewers.secondLooks) memory.talk.push({ author: words, coordinator: answer });
  return { judged: judged.flat(), answer };
}

async function sort(words: string, open: Finding[], { contracts, memory, reviewers }: Desk) {
  const talk = memory.talk
    .slice(-5)
    .flatMap(({ author, coordinator }) => [`Author: ${author}`, `You: ${coordinator}`]);
  const reply = await reviewers.ask({
    role: "hear",
    instructions: HEAR,
    question: [
      rules(contracts, open),
      list(open),
      ...(talk.length > 0 ? [`# Said before\n\n${talk.join("\n\n")}`] : []),
      `# What the author wrote\n\n${words}`,
    ].join("\n\n"),
    check: ({ reasons }) => {
      const unknown = reasons.filter(({ number }) => !open.some((finding) => finding.number === number));
      return unknown.length > 0
        ? `There is no open issue ${unknown.map(({ number }) => number).join(", ")}. The open ones are: ${[...new Set(open.map(({ number }) => number))].join(", ") || "none"}.`
        : undefined;
    },
  });
  return "unfinished" in reply ? reply : reply.answer;
}

/** Without a model nobody can sort a reply, so it has to begin with the number of an open issue. */
function sortByNumber(words: string, open: Finding[]) {
  const [, number, reason] = /^\s*(\d+)(?: is fine)?\W+(.+)$/s.exec(words) ?? [];
  if (reason && open.some((finding) => finding.number === Number(number)))
    return { reasons: [{ number: Number(number), reason }], answer: "" };
  return {
    reasons: [],
    answer: open.length
      ? `Without a model key, begin with the number of one open issue. Your reason applies to every finding in that issue. Try "${open[0]!.number} is fine because ..."`
      : "There are no open issues to answer. Run tenet after your next edit.",
  };
}

/** Reads the contracts side by side, once for every wording of them, and says which ones get in each other's way. */
export async function compare({ contracts, memory, reviewers }: Desk): Promise<Clash[] | Unfinished> {
  const question = contracts
    .map(
      ({ id, text, applies }) =>
        `# Contract ${id}, for the files ${applies.join(", ")}\n\n${withoutExamples(text)}`,
    )
    .join("\n\n");
  const wording = digest(COMPARE, question);
  if (memory.compared.wording !== wording) {
    const reply = await reviewers.ask({ role: "compare", instructions: COMPARE, question });
    if ("unfinished" in reply) return reply;
    memory.compared = { wording, clashes: reply.answer.clashes };
  }
  return memory.compared.clashes;
}

/** Examples often come from another codebase, and two that use different names are not two rules that disagree. */
const withoutExamples = (text: string) =>
  text
    .split(/^(?=## )/m)
    .filter((section) => !/^## (Bad|Good)/.test(section))
    .join("");

const rules = (contracts: Contract[], findings: Finding[]) =>
  contracts
    .filter(({ id }) => findings.some(({ contract }) => contract === id))
    .map(({ id, text }) => `# Contract ${id}\n\n${text}`)
    .join("\n\n");

const list = (findings: Finding[]) =>
  `# The findings\n\n${findings.map((one) => `${one.number} (${one.contract}): ${describeProblem(one)}`).join("\n\n") || "None are open."}`;
