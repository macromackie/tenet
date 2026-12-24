// The exact words a reviewer sees. Changing a word here changes the question, so saved answers to the old one are not reused.
import type { Contract } from "./contracts.ts";
import { type Change, type Line, nearest, type Snapshot } from "./git.ts";
import type { Hint, Measure } from "./measure.ts";
import type { Finding, Problem } from "./memory.ts";

/** One titled part of what a reviewer is shown. */
export type Section = { title: string; text: string };

export const EARLIER = `These findings refer to an older snapshot. The diff compares the current files with the base. Check each open finding against the current code shown above, looking up only missing context. In "earlier", say whether it is fixed. If it remains, cite the current code in "why". Do not report it again as a new problem.`;

export const REVIEW = `You review one change to a codebase against one contract. A contract is a rule the people who own the code wrote down. Decide whether the change keeps it.

The change breaks the contract when all of this is true:
- The contract's own words rule out what the change does, and nothing under "Exceptions" covers it.
- The change causes it. Ignore pre-existing problems. A move counts only when the destination itself breaks the rule. Code brought in from outside, such as from a package, is new.
- You can quote the changed line that causes it. For a move with no line edits, quote the new path. A removed line counts, for example when removing it leaves something unused or unprotected elsewhere.

How to review the change
- Start with the diff. Lines starting with + were added and lines starting with - were removed. Use files marked complete as given. Do not read them again.
- Trace an operation the rule protects. Who calls this? What else does the same job or uses the same result? Check whether an unchanged path still needs the old behavior or should have changed too.
- If evidence is missing, make all "search" or "read" calls in one round. Look up other files or missing parts of an excerpt. Many changes need no lookup.
- Give each problem a short title. Show one concrete case that triggers it and what goes wrong. Cite the other path as evidence when it matters. In "doneWhen", state the observable result of the fix and what must still work.
- Report each separate problem once, at the line that causes it. Do not report anything the contract does not talk about, even a real bug.
- "Kept" is a good answer. When the change keeps the contract, call "verdict" with no problems.

Finish by calling "verdict".`;

export const CHECK = `You are the checker. A reviewer says that a change breaks a contract, and you are new to this. Decide for each finding below whether it stands, by trying to disprove it.

Use "search" and "read" to check the facts it rests on. You can look things up once, with as many calls as you like, so ask for everything you need together. Judge each finding by itself. What you decide about one says nothing about the others.

A finding stands only if all of this is true:
- The facts needed to establish the break are right. Check whether anything elsewhere already deals with it. Correct incidental mistakes in your explanation when the same break still follows from the code.
- The contract's own words rule it out, and nothing under "Exceptions" covers it.
- The change caused it. Ignore pre-existing problems. A move counts only when the destination itself breaks the rule. Code brought in from outside, such as from a package, is new.
- Something goes wrong because of it, and you can say what: who does what, and what then happens that should not. Write the full, corrected explanation under "goesWrong". It replaces the reviewer’s explanation. State which contract requirement the current code breaks, then what follows. Include both even when only the consequence needed correcting. Work it out yourself, because a finding can be right about the break and wrong about what follows. For a contract that keeps code easy to change, that is the next edit that goes wrong, and where. "It may drift", "it is inconsistent" and "a reader could be confused" say nothing.
- It says what is wrong. One that only wonders, or doubts itself, does not stand.

If the code shows that one of these is false, or you cannot say what goes wrong, the finding does not stand. Otherwise it stands. When what goes wrong is real and is what the contract is there to prevent, it stands even if the contract does not name this exact case.

For every new finding that stands, check the proposed fix too. Imagine the author follows it exactly. Would the problem still occur, or would a working feature disappear? Check the order of operations and what other callers still need. In "doneWhen", keep the proposed outcome if it works. Otherwise correct it in one short sentence. Require only what fixes the demonstrated problem. Every alternative you offer must work.

Sometimes the author of the change gives a reason against a finding. Then leave the list above aside and decide between the two. Judge only the reason. Omit "goesWrong" and "doneWhen". The finding does not stand when the reason is true and explains why the contract does not need to hold here. It stands in two cases only:
- The code contradicts the reason. Quote the code that does.
- The reason does not explain why the contract need not hold here. A promise to fix it later, "it is only small", or "I disagree" are not explanations.

Check claims about this repository at the source, including definitions and later edits. A search with no matches does not establish what the code does. For facts outside the repository, such as how an external service behaves or what the owner decided, take the author’s word and set "checked" to false. Never let a finding stand only because you could not check the reason. If the same reason would hold for other code too, suggest one line for the contract's "Exceptions" section.

Finish by calling "verdict", with one entry for every finding.`;

const MAX_FILE = 50_000;
/** About 250,000 tokens. Reviewers miss more when they see less of the change, so this is as much as the models take. */
const MAX_QUESTION = 600_000;
const NO_LINES = `(No line of it changed, or it is not text. If the file itself breaks the contract, for example by where it is now, report that and quote its path.)`;
/** Enough paths to guess where something lives without searching for it. */
const NEARBY = 400;
const WHOLE_FILE = 1_000_000;
const CONTEXT_LINES = 20;
/** Places of one kind to point a reviewer at. */
const HINTS = 30;

export type Part = { files: Change[]; sections: Section[] };

/** The change as sections, in as many parts as its size needs. Every part starts with the list of all changed files. */
export function parts(snapshot: Snapshot, files: Change[]): Part[] {
  const list = { title: "Every file in the change", text: snapshot.changes.map(describeFile).join("\n") };
  const around = {
    title: "Files in the repository, nearest first",
    text: nearest(snapshot.paths, files).slice(0, NEARBY).join("\n"),
  };
  const result: Part[] = [];
  let size = Number.POSITIVE_INFINITY;
  for (const change of files) {
    const section = { title: describeFile(change), text: shorten(snapshot, change.path) };
    if (size + section.text.length > MAX_QUESTION) {
      result.push({ files: [], sections: [around, list] });
      size = 0;
    }
    size += section.text.length;
    result.at(-1)?.files.push(change);
    result.at(-1)?.sections.push(section);
  }
  return result;
}

/** The line for a file in the list of changed files. */
export const describeFile = ({ path, from, status, added, removed }: Change) =>
  `${status} ${from ? `${from} -> ` : ""}${path} (+${added} -${removed})`;

/** The whole file when it is small enough, then only the changed places, then only their beginning. */
function shorten(snapshot: Snapshot, path: string): string {
  const whole = snapshot.diffs(WHOLE_FILE).get(path);
  if (!whole) return NO_LINES;
  if (whole.length <= MAX_FILE) return `Complete file with changes marked\n${whole}`;
  const near = snapshot.diffs(CONTEXT_LINES).get(path);
  if (!near) return NO_LINES;
  if (near.length <= MAX_FILE) return `Excerpts with up to ${CONTEXT_LINES} lines of context\n${near}`;
  return `Truncated excerpts. Use "read" for missing code.\n${near.slice(0, MAX_FILE)}\n(cut here)`;
}

/** Sections with an empty line between them, without those that have nothing to say. */
const page = (...sections: (string | false | undefined)[]) => sections.filter(Boolean).join("\n\n");

/** What one reviewer looks at: some of the changed files, with one contract in mind. */
type View = { contract: Contract; files: Change[]; measure: () => Promise<Measure> };

export async function reviewQuestion(
  { contract, files, measure }: View,
  earlier: Finding[],
  snapshot: Snapshot,
): Promise<string> {
  const hints = evidence(files, await measure());
  return page(
    `# The contract\n\n${contract.text}`,
    `# Your files\n\nLook for problems that these changed files cause. Others check the rest of the change.\n${files.map(({ path }) => `- ${path}`).join("\n")}`,
    numbers(hints),
    await lookAhead(hints.leftovers, snapshot),
    earlier.length > 0 && `# Found earlier\n\n${EARLIER}\n\n${earlier.map(recall).join("\n\n")}`,
  );
}

const recall = (finding: Finding) =>
  `${finding.number} (${finding.state}): ${describeProblem(finding)}${finding.reason ? `\nAccepted because: ${finding.reason}` : ""}`;

export const describeProblem = ({ path, quote, problem, evidence, doneWhen }: Problem) => {
  const seen = evidence ? `See ${evidence.path}\n> ${evidence.quote.trim()}\n` : "";
  return `${path}\n> ${quote.trim()}\n${problem}\n${seen}Done when: ${doneWhen}`;
};

const LABELS = {
  copies: "New lines that repeat other code:",
  surprising: "New lines least like the rest of this repository:",
  leftovers: "Names removed in one place that still appear elsewhere:",
};

const show = ({ path, line, code }: Line) => `${path}:${line}: ${code.trim().slice(0, 200)}`;

/** The same files get the same evidence, however a contract is worded. */
function evidence(files: Change[], result: Measure) {
  const paths = new Set(files.map((file) => file.path));
  const copies = result.copies
    .filter((copy) => paths.has(copy.path))
    .slice(0, HINTS)
    .map(({ path, line, lines, of }) => path + ":" + line + ", " + lines + " lines copied from " + of);
  const surprising = result.surprising.filter((line) => paths.has(line.path)).map(show);
  const leftovers = result.leftovers
    .filter((hint) => hint.paths.some((path) => paths.has(path)))
    .slice(0, HINTS);
  return { copies, surprising, leftovers };
}

function numbers({ copies, surprising, leftovers }: ReturnType<typeof evidence>): string {
  const list = (label: string, lines: string[]) =>
    lines.length > 0 && [label, ...lines.map((line) => "- " + line)].join("\n");
  const all = page(
    list(LABELS.copies, copies),
    list(LABELS.surprising, surprising),
    list(
      LABELS.leftovers,
      leftovers.map(({ what, lines }) => [what, ...lines.map(show)].join("\n  ")),
    ),
  );
  return all && "# Places to look\n\nThese hints are only relevant if the contract covers them.\n\n" + all;
}

const accepted = (reasons: Finding[]) =>
  reasons.length > 0 &&
  `# Reasons accepted before, for the same contract\n\n${reasons.map((finding) => `- ${finding.path}: ${finding.reason}`).join("\n")}`;

/** Something to check: a problem that a reviewer found, and why the author says it is fine if they did. */
export type Claim = { problem: Problem & Pick<Finding, "refused">; reason?: string };

export const checkQuestion = (contract: Contract, claims: Claim[], before: Finding[]): string =>
  page(
    `# The contract\n\n${contract.text}`,
    accepted(before),
    ...claims.map(({ problem, reason }, at) =>
      page(
        `# Finding ${at + 1}\n\n${describeProblem(problem)}`,
        reason && `The author's reason: ${reason}`,
        reason &&
          problem.refused &&
          `Reasons refused before:\n${problem.refused.map((past) => `- "${past.reason}" was refused: ${past.why}`).join("\n")}`,
      ),
    ),
  );

export type Lookup = { tool: "read" | "search"; args: Record<string, string | number> };

const READ_LINES = 400;
/** Lines to show above and below a place that a reviewer would look at anyway. */
const AROUND = 30;

/**
 * Looks up what a reviewer would look up first, because every round of lookups makes the run longer. For leftovers that is the
 * code around every line that still has one of the names.
 */
async function lookAhead(leftovers: Hint[], snapshot: Snapshot): Promise<string> {
  const places = leftovers.flatMap(({ lines }) => lines);
  const byPath = Map.groupBy(places, ({ path }) => path);
  for (const { path } of snapshot.changes) byPath.delete(path);
  const all = await Promise.all(
    Array.from(byPath, async ([path, found]) => {
      const lines = found.map(({ line }) => line);
      const from = Math.max(1, Math.min(...lines) - AROUND);
      const lookup = {
        tool: "read" as const,
        args: { path, from, lines: Math.max(...lines) + AROUND - from },
      };
      return { ...lookup, seen: await look(snapshot, lookup) };
    }),
  );
  return page(
    all.length > 0 &&
      "# Around those names\n\nThe code around each of the lines above that is in a file the change did not touch. There is no need to read it again.",
    ...all.map(({ args, seen }) => `## ${args.path}\n\n${seen}`),
  );
}

/** What the "read" and "search" tools return. */
export async function look(
  snapshot: Pick<Snapshot, "read" | "search">,
  { tool, args }: Lookup,
): Promise<string> {
  if (tool === "search") return snapshot.search(String(args.pattern ?? ""), String(args.within ?? ""));
  const text = snapshot.read(String(args.path ?? ""));
  if (text === undefined) return `There is no text file at ${args.path}.`;
  const lines = text.split("\n");
  const from = Math.max(1, Number(args.from ?? 1));
  const shown = lines.slice(from - 1, from - 1 + Number(args.lines ?? READ_LINES));
  const rest = lines.length - (from - 1 + shown.length);
  const numbered = shown.map((line, at) => `${from + at} ${line.slice(0, 1000)}`).join("\n");
  return numbered + (rest > 0 ? `\n(${rest} more lines; read again with from=${from + shown.length})` : "");
}

export const digest = (...values: unknown[]): string =>
  new Bun.CryptoHasher("sha256").update(JSON.stringify(values)).digest("hex").slice(0, 24);
