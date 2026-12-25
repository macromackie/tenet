// The exact words a reviewer sees. Changing a word here changes the question, so saved answers to the old one are not reused.
import type { Contract } from "./contracts.ts";
import { type Change, type Line, nearest, type Snapshot } from "./git.ts";
import type { Hint, Measure } from "./measure.ts";
import type { Finding, Problem } from "./memory.ts";

/** One titled part of what a reviewer is shown. */
export type Section = { title: string; text: string };

export const EARLIER = `Trace the original trigger on today's code, including moves, changed callers and new rules. Answer each open or accepted finding exactly once.

- If an existing exception still applies, put its number in "earlier" with "decision": "accepted". In "why", check the premise against all current uses. Keeping an exception is not a fix.
- If the problem is gone or was mistaken, use "earlier" with "decision": "fixed". In "why", show what removed the trigger or disproved it and what still works.
- If the breach remains or returns, give one complete current entry in "problems" with "earlier" set to its finding number. In "why", identify the same obligation and operation and the facts that still fail or overturn an exception. Rewrite the problem and "doneWhen" together. Update or omit old evidence.

Give a different breach a separate entry without a link, even on the same line.`;

const SCOPE =
  "Compare the same case before and after the change. Check exceptions, deliberate differences and actual migration steps. Ignore pre-existing problems. Code brought in from outside the repository is new. A pure move counts only if the destination breaks the rule.";

const PROOF = `Use a case the callers, data or contract allow. Trace the input through the guards to a wrong result. A direct violation of a written design rule also counts. Establish ownership from the rule or existing work. Calling the owner need not duplicate its job. For a split policy, show the same decision in both places and which result would be wrong after changing just one. For wording, show the wrong action a reader would take by following the text. Do not invent a step in the workflow. Leave out preferences and hypothetical features.`;

export const REVIEW = `You review one change against one contract. Start with the assigned diff (+ added, - removed). Use the supplied files. Make any needed "search" and "read" calls together.

Follow each operation the rule protects from caller to result, including unchanged callers. When one path fails, check every other path that makes the same decision or publishes that result. Try the closest case that should still work. Check independent failures too.

Report only breaks caused by your assigned changes. ${SCOPE}
${PROOF}

Give each problem once. Name the rule, cause and consequence. Use the assigned file as "path". Quote the responsible added or removed line, or the file entry for a pure move. If the break appears elsewhere, put that other file and quote in "evidence". In "doneWhen", cover the affected paths together and preserve the working case. Leave the implementation open unless the rule specifies it.

Call "verdict" after checking the whole assignment. If it keeps the contract, return no problems.`;

export const CHECK = `You are the checker. Judge each finding independently by trying to disprove it. Verify the trigger at its source and the safeguards at their definitions. Use the surrounding code and tests. Make any needed "search" and "read" calls together.

A finding stands only when this change breaks the contract. ${SCOPE}
${PROOF}

Test the reviewer's explanation yourself. If an example is weak, try a case that distinguishes the two paths before deciding. For a late or repeated claim, identify the changed premise or concrete evidence missed earlier. A new wording alone changes nothing. A past dismissal can be wrong.

For a linked earlier finding, check the obligation and affected operation. Set "different" to true if either differs, even on the same line. Judge the current claim on its own merits. When dismissing a revision or correcting a link, check the original open finding too. For that decision "resolved" is required. Explain why the original trigger is gone or the original claim was mistaken and the required behavior holds. Use an empty string if you cannot establish that. Disproving a new claim alone cannot close an old one.

An accepted reason applies only within its stated scope. To reopen it, show what invalidates the reason. A closed finding’s history grants no permission today.

For each new or revised finding that stands, supply both fields.

- "goesWrong" replaces the entire explanation. Name the requirement, the current cause and the consequence. Show the proof, including what changed or was missed for a reversal.
- "doneWhen" gives the checked outcome in one sentence. Test the fix against the failing case, other paths to that result and the nearest working case. Preserve what the contract and existing callers require. A limit or interface introduced by this draft can itself be wrong. Try inputs just beyond any new limit. Correct advice that leaves the defect or loses needed behavior. Require a particular implementation only if the contract does.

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
  return page(
    `# The contract\n\n${contract.text}`,
    numbers(hints),
    await lookAhead(hints.leftovers, snapshot),
    `# Your files\n\nOnly these files can be "path". Any file can supply evidence.\n${files.map(({ path }) => `- ${path}`).join("\n")}`,
    files.length < snapshot.changes.length &&
      `# Assigned lines against the base\n\n${excerpt(files.map(({ path }) => `${path}\n${snapshot.diffs(0).get(path) || NO_LINES}`).join("\n"), 6000)}`,
    changes &&
      `# Edited since the last complete review\n\n${excerpt(changes, 3000)}\n\nStart with the repair. Check what these edits can change, including unchanged callers. Then check the whole assigned diff. For any new issue explain in "why" what this edit broke or what the earlier review missed.`,
    previous.length > 0 &&
      `${priorDecisions(previous)}\n\nLink a returning fixed finding by number. Explain the change or earlier mistake in "why".`,
    earlier.length > 0 && `# Found earlier\n\n${EARLIER}\n\n${earlier.map(recall).join("\n\n")}`,
  );
}

const excerpt = (text: string, limit: number) =>
  text.length > limit ? text.slice(0, limit) + "… (cut short)" : text;

function priorDecisions(previous: Finding[]) {
  if (!previous.length) return "";
  const recent = previous.slice(-6).map(({ number, state, path, problem, resolution, note, doneWhen }) => {
    const label = state === "fixed" ? `Fixed finding ${number}` : "Dismissed";
    return `${label} in ${path}: ${excerpt(problem, 360)}\n${excerpt(resolution ?? note ?? doneWhen, 360)}`;
  });
  const omitted = previous.length > recent.length ? " (older decisions omitted)" : "";
  return `# Prior decisions${omitted}\n\nCheck the current evidence. A dismissed claim never became an issue. New evidence can establish it as a new problem.\n\n${recent.join("\n\n")}`;
}

const recall = (finding: Finding) =>
  `${finding.number} (${finding.state}): ${describeProblem(finding)}${finding.reason ? `\nAccepted because: ${finding.reason}` : ""}${finding.resolution ? `\nHistory: ${finding.resolution}` : ""}`;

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

export const checkQuestion = (contract: Contract, claims: Claim[], prior: Finding[]): string =>
  page(
    `# The contract\n\n${contract.text}`,
    priorDecisions(prior),
    ...claims.map(({ problem, previous, why, reason }, at) =>
      page(
        `# Finding ${at + 1}\n\n${describeProblem(problem)}`,
        previous && `Earlier finding\n${recall(previous)}`,
        why && `Reviewer’s explanation: ${why}`,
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
