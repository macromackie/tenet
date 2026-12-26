// The one agent that whoever runs Tenet talks to. It puts findings together and hears replies, but it never judges: the checker
// decides about every finding and every reason.
import type { Contract } from "./contracts.ts";
import type { Snapshot } from "./git.ts";
import { describeProblem, digest } from "./question.ts";
import type { Arranged, Compared, Finding, Memory } from "./memory.ts";
import { judge, type Verdict } from "./review.ts";
import { issueOf } from "./findings.ts";
import type { Reviewers, Unfinished } from "./reviewer.ts";

const ARRANGE = `Several reviewers each checked one change against one contract, and none of them saw what the others found. You put their findings together before the author of the change reads them.

Make a group in two cases. A shared file or line is not enough. Leave out every finding that stands alone. Most do.

- One edit settles all the findings. Give a short title and describe the problem once. Preserve each checked cause and consequence. Keep every checked outcome in "doneWhen", including the order of operations and behavior that must keep working. Add no new requirements.
- The contracts themselves demand incompatible outcomes for the same case. Disagreement between suggested fixes alone is not a conflict. Name the conflict in the title and say what each contract requires. In "doneWhen", state the decision the owner needs to make. Do not invent a compromise or choose a winner.

Under "worst", list the findings that would do the most harm if they stayed, to the people who use or run this software or to their data. Put the worst first, name five at most, and leave it out when nobody but the next reader of the code would notice. Finish by calling "verdict".`;

const HEAR = `You speak for the reviewers of a change. Each finding below says how the change breaks a contract, and the author of the change has written back. Sort what they wrote:

- The number is an issue number. Several findings can share one issue. When the author disputes any part of a finding or explains an exception, put the issue number and their reason under "reasons" once for the entire issue. Keep their words, include everything they said that bears on it, and add nothing. Someone else decides whether the reason holds, so do not say what you think of it. If one reason covers several issues, list each issue once.
- Answer what they ask, under "answer", in one to three plain sentences. Use "search" and "read" first if the answer is in the code. If the contracts demand incompatible outcomes, name the decision their owner needs to make.
- Leave "answer" empty when they ask nothing. Do not mention a finding that they did not ask about, or that they say is fixed.

The findings are from before the latest edits, and their reviewers are reading the new code right now. The author sees what they decide beside your answer. So do not say whether something is fixed, still open, or keeps a contract. Say what the contract asks for and what the code does. You cannot accept a finding or change a contract either.

A finding is settled in one of three ways: the code changes, the author gives a reason why the contract need not hold here, or the contract itself gets a line under "Exceptions" because the reason holds elsewhere too. Finish by calling "verdict".`;

const COMPARE = `These are the contracts of one codebase. Each is given to its own reviewer, and someone who changes the code has to keep all of them.

Report only what would make trouble for that person. Usually there is nothing, and an empty list is a good answer:
- Two contracts that cannot both be kept for some piece of code. Name the code.
- Two contracts with nearly the same rule, so that almost every problem with one would be reported again for the other. Say which one should keep it. Contracts that agree where they meet are fine, and so is a line under "Exceptions" that repeats a part of another contract.

Some contracts may be about how contracts are written. Whether the others keep those is not your question.

Finish by calling "verdict".`;

/** One issue can need a single edit or a decision from the owner. */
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
  if (open.length < 2) return items(open, memory.arranged);
  const contractsText = rules(contracts, open);
  const findingsText = list(open);
  const key = digest(ARRANGE, contractsText, findingsText);
  if (memory.arranged.key !== key) {
    const question = `${contractsText}\n\n${findingsText}`;
    const reply = await reviewers.ask({ role: "arrange", instructions: ARRANGE, question });
    if ("unfinished" in reply) return reply;
    memory.arranged = { key, ...reply.answer };
  }
  return items(open, memory.arranged);
}

/** A retry addresses the same groups, but their old summaries may describe code that has changed. */
export function pendingIssues(open: Finding[], replying: boolean): Item[] {
  if (!replying) return items(open, { key: "", groups: [] });
  const groups = Map.groupBy(open, (f) => f.issue ?? f);
  return Array.from(groups.values(), (findings) => ({
    findings,
    problem: [...new Set(findings.map((f) => f.problem))].join(" "),
    doneWhen: [...new Set(findings.map((f) => f.doneWhen))].join(" "),
  }));
}

/** Every open finding once, the worst first. */
function items(all: Finding[], { groups, worst = [] }: Arranged): Item[] {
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

/** The author replied to the old issue numbers. The checker needs the evidence after the edits. */
export async function hear(
  words: string,
  original: Finding[],
  reviewed: Promise<Finding[]>,
  desk: Desk,
): Promise<Heard | Unfinished> {
  const { contracts, memory } = desk;

  const visible = original.map((finding) => ({ ...finding, number: issueOf(finding) }));
  const sorted = await sort(words, visible, desk);
  if ("unfinished" in sorted) return sorted;
  const { reasons, answer } = sorted;
  const open = reasons.length ? await reviewed : [];
  const issues = new Map(original.map((f) => [f.number, issueOf(f)]));
  const disputes = open.flatMap((finding) => {
    const reason = reasons.find((r) => r.number === issues.get(finding.number))?.reason;
    return reason ? [{ finding, reason }] : [];
  });
  const disputed = contracts.flatMap((contract) => {
    const mine = disputes.filter(({ finding }) => finding.contract === contract.id);
    return mine.length > 0 ? [judge(mine, contract, desk)] : [];
  });
  const judged = await Promise.all(disputed);
  memory.talk.push({ author: words, coordinator: answer });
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
