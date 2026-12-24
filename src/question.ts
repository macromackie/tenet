// The exact words a reviewer sees. Changing a word here changes the question, so saved answers to the old one are not reused.
import type { Contract } from "./contracts.ts";
import { type Change, type Line, nearest, type Snapshot } from "./git.ts";
import type { Hint, Measure } from "./measure.ts";
import type { Finding, Problem } from "./memory.ts";

/** One titled part of what a reviewer is shown. */
export type Section = { title: string; text: string };

export const REVIEW = `You review one change to a codebase against one contract. A contract is a rule the people who own the code wrote down. Decide whether the change keeps it.

The change breaks the contract when all of this is true:
- The contract's own words rule out what the change does, and nothing under "Exceptions" covers it.
- The change causes it. Code that was already here and did not change, or that only moved within this repository, does not count. Code brought in from outside, such as from a package, is new.
- You can quote the changed line that causes it. A removed line counts, for example when removing it leaves something unused or unprotected elsewhere.

Work like this:
- Read the change first. Lines starting with + were added and lines starting with - were removed. The other lines are there for context.
- Then look up what the contract makes relevant in the rest of the code: who calls this, what else does the same job, what the change should have updated and did not. You can look things up once, with as many "search" and "read" calls as you like, so decide everything you want to know and ask for all of it together. You already have every changed file as it is now, so do not read those again unless one says that it was cut. Many changes need no lookup at all.
- Before you report a problem, check the facts it rests on. The checker will try to disprove it.
- Report each separate problem once, at the line that causes it. Do not report anything the contract does not talk about, even a real bug.
- "Kept" is a good answer. When the change keeps the contract, call "verdict" with no problems.

Finish by calling "verdict".`;

export const CHECK = `You are the checker. A reviewer says that a change breaks a contract, and you are new to this. Decide for each finding below whether it stands, by trying to disprove it.

Use "search" and "read" to check the facts it rests on. You can look things up once, with as many calls as you like, so ask for everything you need together. Judge each finding by itself. What you decide about one says nothing about the others.

A finding stands only if all of this is true:
- The facts are right. The code does what the finding says, and nothing elsewhere already deals with it.
- The contract's own words rule it out, and nothing under "Exceptions" covers it.
- The change caused it. Code that was already here and did not change, or that only moved within this repository, does not count. Code brought in from outside, such as from a package, is new.
- Something goes wrong because of it, and you can say what: who does what, and what then happens that should not. Work it out yourself, because a finding can be right about the break and wrong about what follows. For a contract that keeps code easy to change, that is the next edit that goes wrong, and where. "It may drift", "it is inconsistent" and "a reader could be confused" say nothing.
- It says what is wrong. One that only wonders, or doubts itself, does not stand.

If the code shows that one of these is false, or you cannot say what goes wrong, the finding does not stand. Otherwise it stands. When what goes wrong is real and is what the contract is there to prevent, it stands even if the contract does not name this exact case.

Sometimes the author of the change gives a reason against a finding. Then leave the list above aside and decide between the two. Only the reason counts, and you do not have to say what goes wrong. The finding does not stand when the reason is true and explains why the contract does not need to hold here. It stands in two cases only:
- The code contradicts the reason. Quote the code that does.
- The reason does not explain why the contract need not hold here. A promise to fix it later, "it is only small", or "I disagree" are not explanations.

Some reasons rest on something you cannot see from here, such as how an outside service behaves or what the owner of the code decided. Believe those and set "checked" to false. Never let a finding stand only because you could not check the reason. If the same reason would hold for other code too, suggest one line for the contract's "Exceptions" section.

Finish by calling "verdict", with one entry for every finding.`;

const MAX_FILE = 50_000;
/** About 250,000 tokens. Reviewers miss more when they see less of the change, so this is as much as the models take. */
const MAX_QUESTION = 600_000;
const NO_LINES = `(No line of it changed, or it is not text. If the file itself breaks the contract, for example by where it is now, report that and quote its path.)`;
/** Enough paths to guess where something lives without searching for it. */
const NEARBY = 400;
const WHOLE_FILE = 1_000_000;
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
  if (whole.length <= MAX_FILE) return whole;
  const near = snapshot.diffs(20).get(path) ?? "";
  if (near.length <= MAX_FILE) return near;
  return `${near.slice(0, MAX_FILE)}\n(cut here: ${near.length - MAX_FILE} more characters; use "read" for the rest)`;
}

/** Sections with an empty line between them, without those that have nothing to say. */
const page = (...sections: (string | false | undefined)[]) => sections.filter(Boolean).join("\n\n");

/** What one reviewer looks at: some of the changed files, with one contract in mind. */
type View = { contract: Contract; files: Change[]; measure: () => Promise<Measure> };

export async function reviewQuestion(view: View, earlier: Finding[], lookedUp: string): Promise<string> {
  const { contract, files } = view;
  return page(
    `# The contract\n\n${contract.text}`,
    `# Your files\n\nLook for problems that these changed files cause. Others check the rest of the change.\n${files.map(({ path }) => `- ${path}`).join("\n")}`,
    await numbers(view),
    lookedUp,
    earlier.length > 0 &&
      `# Found earlier\n\nThese were found before the latest edits. In "earlier", say for each open one whether it is fixed now. Do not report any of them again as a new problem.\n\n${earlier.map(recall).join("\n\n")}`,
  );
}

const recall = (finding: Finding) =>
  `${finding.number} (${finding.state}): ${describeProblem(finding)}${finding.reason ? `\nAccepted because: ${finding.reason}` : ""}`;

export const describeProblem = ({ path, quote, problem, evidence, doneWhen }: Problem) => {
  const seen = evidence ? `See ${evidence.path}\n> ${evidence.quote.trim()}\n` : "";
  return `${path}\n> ${quote.trim()}\n${problem}\n${seen}Done when: ${doneWhen}`;
};

/** What code counts, and the words that make a contract ask for it. */
const COUNTED = {
  copies: { about: /\bcop(y|ies|ied)\b/i, title: "New lines that repeat other code:" },
  surprising: { about: /surpris/i, title: "New lines least like the rest of this repository:" },
  leftovers: {
    about: /left behind|leftover|nothing behind/i,
    title:
      "Names that the change stopped using somewhere, and every line in the repository that still has them. Check whether anything still needs these lines:",
  },
};
type Kind = keyof typeof COUNTED;

const inWords = ({ copies, surprising, leftovers }: Measure): Record<Kind, Hint[]> => ({
  copies: copies.map(({ path, line, lines, of }) => {
    return { paths: [path], what: `${path}:${line}, ${lines} lines, the same as ${of}`, lines: [] };
  }),
  surprising: surprising.map((line) => ({ paths: [line.path], what: show(line), lines: [] })),
  leftovers,
});
const show = ({ path, line, code }: Line) => `${path}:${line}: ${code.trim().slice(0, 200)}`;

/** What was counted in these files. A contract that does not talk about it neither waits for it nor gets it. */
async function counted(kind: Kind, { contract, files, measure }: View): Promise<Hint[]> {
  if (!COUNTED[kind].about.test(contract.text)) return [];
  const all = inWords(await measure())[kind];
  return all.filter(({ paths }) => files.some(({ path }) => paths.includes(path))).slice(0, HINTS);
}

async function numbers(view: View): Promise<string> {
  const lists = (Object.keys(COUNTED) as Kind[]).map(async (kind) => {
    const here = (await counted(kind, view)).map(({ what, lines }) => [`- ${what}`, ...lines.map(show)]);
    return here.length > 0 && [COUNTED[kind].title, ...here.map((each) => each.join("\n  "))].join("\n");
  });
  const all = page(...(await Promise.all(lists)));
  return all && `# Places to look\n\nTenet found these by counting. They are hints and not proof.\n\n${all}`;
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

/** Something a reviewer looked up, and a hash of what it saw. A saved answer holds only while this stays the same. */
export type Lookup = { tool: "read" | "search"; args: Record<string, string | number>; saw: string };

const READ_LINES = 400;
/** Lines to show above and below a place that a reviewer would look at anyway. */
const AROUND = 30;

/**
 * Looks up what a reviewer would look up first, because every round of lookups makes the run longer. For leftovers that is the
 * code around every line that still has one of the names.
 */
export async function lookAhead(
  view: View,
  snapshot: Snapshot,
): Promise<{ lookups: Lookup[]; text: string }> {
  const leftovers = await counted("leftovers", view);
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
  return {
    lookups: all.map(({ seen, ...lookup }) => ({ ...lookup, saw: digest(seen) })),
    text: page(
      all.length > 0 &&
        "# Around those names\n\nThe code around each of the lines above that is in a file the change did not touch. There is no need to read it again.",
      ...all.map(({ args, seen }) => `## ${args.path}\n\n${seen}`),
    ),
  };
}

/** What the "read" and "search" tools return. */
export async function look(
  snapshot: Pick<Snapshot, "read" | "search">,
  { tool, args }: Omit<Lookup, "saw">,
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
