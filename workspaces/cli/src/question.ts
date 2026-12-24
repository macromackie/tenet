// The exact words a reviewer sees. Changing a word here changes the question, so saved answers to the old one are not reused.
import type { Contract } from "./contracts.ts";
import { type Change, type Line, nearest, type Snapshot } from "./git.ts";
import type { Hint, Measure } from "./measure.ts";
import type { Finding, Problem } from "./memory.ts";

/** One titled part of what a reviewer is shown. */
export type Section = { title: string; text: string };

export const EARLIER = `Recheck the original trigger and what must still work against today's code and contract. Follow the operation through moves and extractions. Check each accepted reason against the current callers and keep external decisions within their stated scope.

Answer each open or accepted finding exactly once:
- If resolved, put its number in "earlier" with "fixed": true and explain the fix in "why". If the accepted reason still applies, use "fixed": false and explain why.
- If the breach remains or returns, give a complete current entry in "problems". Set its "earlier" to the finding number. In "why", identify the same obligation and operation and explain which facts still fail or overturn the previous decision. Replace the title, trigger, quote, consequence and "doneWhen" together.

Give a distinct breach its own entry without a link, even on the same line. Matching words alone prove nothing.`;

const SCOPE =
  "Check exceptions, deliberate differences and actual migration steps. Ignore pre-existing problems. Code brought in from outside is new. A pure move counts only if the destination breaks the rule.";

export const REVIEW = `You review one change against one contract. Follow each operation the rule protects from its current callers to its result. Try the same input on paths that should agree, including unchanged ones. Where do they first differ? Does the rule require them to agree?

Start with the diff (+ added, - removed). Use complete files as given. If you need other files or missing context, make all "search" and "read" calls in one round.

Report only breaks caused by your assigned changes. Quote the added or removed line responsible. For a pure move, quote the file's entry in the change list. ${SCOPE}

Use inputs and states the callers, data or contract allow. Name the requirement and show what follows from the code. Any of these can establish a break.

- A concrete input or action gives the wrong result.
- The change directly violates a design rule. Show exactly how, even if the code runs correctly.
- One existing decision now needs two edits. Show both places and which result would be wrong after just one edit.

Leave out imagined features, preferences and bugs outside the contract. Give each separate problem once, with a short title and evidence from the other path when relevant. In "doneWhen", state a testable outcome that preserves what callers still need. Leave the implementation open unless the rule specifies it.

Check all the operations before calling "verdict". If the change keeps the contract, return no problems.`;

export const CHECK = `You are the checker. Decide whether each finding stands by trying to disprove it. Look for the strongest counterexample in the contract, callers, tests and safeguards. Make all needed "search" and "read" calls in one round. Verify a safeguard at its definition before using it to dismiss a finding. Judge each finding independently.

A finding stands only when the change causes a break under the contract's own words. ${SCOPE}

For a linked earlier finding, check the obligation and affected operation. Set "different" to true if either differs, even on the same line. Judge the current claim on its own merits. When dismissing a revision or correcting a link, check the original open finding too. For that decision "resolved" is required. Explain why the original trigger is gone or the original claim was mistaken and the required behavior holds. Use an empty string if you cannot establish that. Disproving a new claim alone cannot close an old one.

An accepted reason applies only within its stated scope. To reopen the same finding, explain which premise no longer holds.

For each new or revised finding that stands, supply both fields.

- "goesWrong" replaces the entire explanation. Name the requirement, the current cause and the consequence. Show a failing case, a direct breach of an explicit design rule, or the two edits needed to change one existing policy. Correct mistakes if the same break still follows. Reject speculation about future needs.
- "doneWhen" gives the checked outcome in one sentence. Trace the proposed fix in order on the failing case and a related case that works. Compare each affected caller's result before the change, now and after the fix. Preserve what the contract and existing callers require. A limit or interface introduced by this draft can itself be wrong. Try inputs just beyond any new limit. Correct advice that leaves the defect or loses needed behavior. Require a particular implementation only if the contract does.

Only for a finding marked "The author's reason", judge the reply instead. Omit "goesWrong" and "doneWhen". The finding stands only if the code contradicts the reason (quote it under "contradiction") or the reason fails to explain the exception. A promise to fix it later or bare disagreement is insufficient.

Check repository claims at the source, including later edits. An empty search proves little. Take the author's word for external facts or owner decisions and set "checked" to false. Never reject a reason just because you cannot verify it. If an accepted reason applies more widely, suggest a line for "Exceptions".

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
  { changes, previous }: { changes: string; previous: Finding[] },
): Promise<string> {
  const hints = evidence(files, await measure());
  const excerpt = (text: string) => (text.length > 360 ? text.slice(0, 360) + "… (cut short)" : text);
  const resolved = previous.slice(-6).map(({ number, state, path, problem, note, doneWhen }) => {
    const label = state === "fixed" ? `Fixed finding ${number}` : "Dismissed";
    return `${label} in ${path}: ${excerpt(problem)}\n${excerpt(note ?? doneWhen)}`;
  });
  return page(
    `# The contract\n\n${contract.text}`,
    `# Your files\n\nLook for problems that these changed files cause. Others check the rest of the change.\n${files.map(({ path }) => `- ${path}`).join("\n")}`,
    numbers(hints),
    await lookAhead(hints.leftovers, snapshot),
    changes &&
      `# Edited since the last complete review\n\n${changes.length > 3000 ? changes.slice(0, 3000) + "\n(list cut short)" : changes}\n\nFollow the effects of these edits, including on unchanged callers. Check the entire assigned diff. Explain any earlier mistake you discover.`,
    resolved.length > 0 &&
      `# Prior decisions${previous.length > resolved.length ? " (older decisions omitted)" : ""}\n\nCheck the current evidence before reversing a decision. Link a returning fixed finding by number. A dismissed claim never became an issue. If evidence now proves it, report a new problem. Explain what changed or was missed.\n\n${resolved.join("\n\n")}`,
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

/** Something to check: a problem that a reviewer found, and why the author says it is fine if they did. */
export type Claim = {
  problem: Problem & Pick<Finding, "refused">;
  previous?: Finding;
  why?: string;
  reason?: string;
};

export const checkQuestion = (contract: Contract, claims: Claim[]): string =>
  page(
    `# The contract\n\n${contract.text}`,
    ...claims.map(({ problem, previous, why, reason }, at) =>
      page(
        `# Finding ${at + 1}\n\n${describeProblem(problem)}`,
        previous && `Earlier finding\n${recall(previous)}`,
        why && `Why it comes up again: ${why}`,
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
