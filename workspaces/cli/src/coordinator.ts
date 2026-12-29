// The one agent that whoever runs Tenet talks to. It puts findings together and hears replies, but it never judges: the checker
// decides about every finding and every reason.
import type { Contract } from "./contracts.ts";
import type { Snapshot } from "./git.ts";
import { describeProblem, digest } from "./question.ts";
import type { Arranged, Compared, Finding, Memory } from "./memory.ts";
import { judge, type Verdict } from "./review.ts";
import { issueOf } from "./findings.ts";
import type { Reviewers, Unfinished } from "./reviewer.ts";

const ARRANGE = `The author sees one issue per group. Use each finding in at most one group. Omit standalone findings. Use the code's own terms and leave finding numbers out of the explanation. A shared line isn't enough. Group findings only when:

- One edit settles them. Name the fault in a short title. Keep the inputs that trigger each failure. Give each cause and consequence once. In "doneWhen", use a short sentence per outcome. Preserve order and working cases. Add no requirements.
- Two contracts require incompatible outcomes for the same case. Keep them together. Say what both require and where they disagree. In "doneWhen", ask the owner to choose between the outcomes. Different fixes alone don't conflict.

In "worst", list up to five findings that harm users, operators or their data, worst first. Omit it if only readers of the code would notice. Finish by calling "verdict".`;

const HEAR = `Read the author's reply to the previous review. The numbers refer to issues. Several findings may share one issue.

- For each dispute or exception, put the issue number and the author's reason in "reasons". Include each affected issue once. Keep all relevant words exactly as written. Add nothing and leave judgment to the checker.
- In "answer", respond only to questions. Lead with the answer and cite the deciding detail. Use "search" and "read" first for questions about code. If contracts conflict, say what the owner must decide. Use one to three short sentences. Leave "answer" empty when there is no question.

Reviewers are checking the new edits separately. In your answer, say what the rule requires and what the code does. Skip findings the author says are fixed. Do not decide an issue's status or change a contract.

The author can fix the code, explain a one-off exception or add a recurring one under "Exceptions". Finish by calling "verdict".`;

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
    const reply = await reviewers.ask({
      role: "arrange",
      instructions: ARRANGE,
      question,
      check: ({ groups }) => {
        const numbers = groups.flatMap((group) => group.numbers);
        return new Set(numbers).size === numbers.length
          ? undefined
          : "Use each finding at most once. Keep conflicting outcomes together for the owner to decide.";
      },
    });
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
