// The exact words a reviewer sees. Changing a word here changes the question, so saved answers to the old one are not reused.
import { posix } from "node:path";
import type { Contract } from "./contracts.ts";
import { type Change, type Line, nearest, type Snapshot } from "./git.ts";
import type { Hint, Measure } from "./measure.ts";
import type { Finding, Problem } from "./memory.ts";

/** One titled part of what a reviewer is shown. */
export type Section = { title: string; text: string };

export const EARLIER = `Trace the original trigger on today's code, including moves, changed callers and new rules. Answer each open or accepted finding exactly once.

- If a reason already accepted for this finding still applies, put its number in "earlier" with "decision": "accepted". In "why", check the premise against all current uses. Keeping an exception is not a fix.
- If the problem is gone or was mistaken, use "earlier" with "decision": "fixed". In "why", show what removed the trigger or disproved it and what still works.
- If the breach remains or returns, give one complete current entry in "problems" with "earlier" set to its finding number. In "why", identify the same obligation and operation and the facts that still fail or overturn an exception. Rewrite the problem and "doneWhen" together. Update or omit old evidence.

Give a different breach a separate entry without a link, even on the same line.`;

const SCOPE =
  "Compare the same case before and after. Respect exceptions, deliberate differences and real migration steps. Ignore unrelated old problems. When the contract requires a new outcome, leaving one route unchanged can break that promise. Code brought in from outside the repository is new. A pure move counts only if the destination breaks the rule.";

const PROOF = `Use a case the callers, data or contract allow. Trace the input through the guards to a wrong result. A direct violation of a written design rule also counts. Establish ownership from the rule or existing work. Calling the owner need not duplicate its job. For a split policy, show why the callers must agree today, where each makes the decision and which caller a fix in just one place would miss. For wording, show the wrong action a reader would take by following the text. Do not invent a step in the workflow. Leave out preferences and hypothetical features.`;

export const REVIEW = `You review one change against one contract. Start with the assigned diff (+ added, - removed). Use complete files already shown. Request missing evidence in one batch of "search" and "read" calls.

What does the rule require for each caller? Try to disprove each outcome independently. Even if the edited path works, trace other ways to get that result, including paths that bypass the edited code. Where state matters, start with existing data, make the change and try again. Check the next call after failure and the nearest case that must keep working. Check every assigned file before answering.

Report only breaks caused by your assigned changes. ${SCOPE}
${PROOF}

Give each problem once. Name the rule, cause and consequence. Use the assigned file as "path". Quote the line that shows the break. It may be a removed line, a file entry for a move, or an unchanged line in the assigned file that bypasses a new requirement. If the break appears elsewhere, put that other file and quote in "evidence". In "doneWhen", cover the affected paths together and preserve the working case. Leave the implementation open unless the rule specifies it.

Call "verdict" after checking the whole assignment. If it keeps the contract, return no problems.`;

const VERIFY = `You are the checker. Judge each finding independently by trying to disprove it. Verify the trigger at its source and the safeguards at their definitions. Use the surrounding code and tests. Make any needed "search" and "read" calls together. Finish by calling "verdict" with one entry per finding.`;

export const CHECK = `${VERIFY}

A finding stands only when this change breaks the contract. ${SCOPE}
${PROOF}

Identify the assigned edit that breaks the rule or leaves a required outcome incomplete. An unchanged line can demonstrate a bypass. Test the reviewer's explanation yourself. Try the same case through another route and after a relevant state change. Check which outcomes the contract actually requires. A weak example can have a sound replacement. A different requirement needs its own rule.

For a linked earlier finding, check the obligation and affected operation. Set "different" to true if either differs, even on the same line. Judge the current claim on its own merits. When dismissing a revision or correcting a link, check the original open finding too. For that decision "resolved" is required. Explain why the original trigger is gone or the original claim was mistaken and the required behavior holds. Use an empty string if you cannot establish that. Disproving a new claim alone cannot close an old one.

An accepted reason applies only within its stated scope. To reopen it, show what invalidates the reason. A closed finding’s history grants no permission today.

For each new or revised finding that stands, keep only verified facts in "title" and "evidence". Supply both fields below.

- "goesWrong" replaces the entire explanation. Give a small example the author can check. Name the requirement, the current cause and the consequence. Show the proof, including what changed or was missed for a reversal.
- "doneWhen" gives one check that would expose an incomplete repair. Cover the failing case, all routes to that result and the closest working case, including repeated use. Preserve what the contract and existing callers require. A limit or interface introduced by this draft can itself be wrong. Try inputs just beyond any new limit. Correct advice that leaves the defect or loses needed behavior. Require a particular implementation only if the contract does.`;

export const REPLY = `${VERIFY}

Decide whether the author's reason justifies an exception to this finding. Test each factual claim about the repository at its definition, including files outside the diff and later changes. Use "search" and "read" before treating a claim as external. An empty search proves little. Accept external facts and explicit owner decisions with "checked" set to false. Explain the deciding evidence in "why".

- If the reason settles the finding, set "stands" to false. Suggest an "Exceptions" line if it generalizes.
- If the author disproves part of the finding, set "stands" to true for the proven remainder of the same obligation and operation. Replace "goesWrong" and "doneWhen" with just that breach and the check that settles it. Preserve what the author showed was correct. Drop disproved claims from "title" and "evidence" too.
- If the whole finding stands, quote the code refuting the reason in "contradiction" or explain why the reason gives no justification. A style preference, disagreement or promise to fix it later gives no exception.

For a full acceptance or refusal, omit "goesWrong", "doneWhen", "title" and "evidence".`;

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

type Part = { files: Change[]; sections: Section[] };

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

/** A relative link can supply evidence without making the linked file another rule. */
function rule(contract: Contract, snapshot: Snapshot) {
  const links = new Set<string>();
  Bun.markdown.render(contract.text, {
    link(label, { href }) {
      const raw = href.split(/[?#]/)[0];
      if (!raw || links.size >= 4) return label;
      let target: string;
      try {
        target = decodeURIComponent(raw);
      } catch {
        return label;
      }
      if (/^(?:\/|[a-z][a-z0-9+.-]*:)/i.test(target)) return label;
      const path = posix.join(posix.dirname(contract.path), target);
      if (snapshot.paths.has(path) && path !== contract.path) links.add(path);
      return label;
    },
  });
  const evidence = [];
  for (const path of links) {
    const text = snapshot.read(path);
    if (text) evidence.push(`## ${path}\n${excerpt(text, 3000)}`);
  }
  return page(
    `# The contract\n\n${contract.text}`,
    evidence.length > 0 && "# Files linked by the contract (evidence only)",
    ...evidence,
  );
}

function repair(changes: string) {
  return (
    changes &&
    `# Edited since the last complete review\n\n${excerpt(changes, 4000)}\n\nThe assigned diff is against the base. A line marked + there may already have been reviewed. For each new claim explain in "why" what the repair broke, which premise changed or exactly what the previous review missed. A change of preference is insufficient.`
  );
}

/** A long first file should not crowd every other file out of the reminder. */
function assignedLines(files: Change[], snapshot: Snapshot) {
  const patches = snapshot.diffs(0);
  const each = Math.floor(6000 / files.length);
  return files
    .map(({ path }) => {
      const text = patches.get(path) || NO_LINES;
      const half = Math.floor(each / 2);
      const lines =
        text.length <= each
          ? text
          : text.slice(0, half) + "\n… (middle omitted) …\n" + text.slice(text.length - half);
      return `${path}\n${lines}`;
    })
    .join("\n");
}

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
    rule(contract, snapshot),
    numbers(hints),
    lookAhead(hints.leftovers, snapshot),
    `# Your files\n\nOnly these files can be "path". Any file can supply evidence.\n${files.map(({ path }) => `- ${path}`).join("\n")}`,
    files.length < snapshot.changes.length &&
      `# Assigned lines against the base\n\n${assignedLines(files, snapshot)}`,
    repair(changes),
    changes && "Trace the repair through unchanged callers and check the full assignment.",
    previous.length > 0 &&
      `${priorDecisions(previous)}\n\nLeave closed findings out of the "earlier" list. If the same breach returns, link its number in "problems" and explain why.`,
    earlier.length > 0 && `# Found earlier\n\n${EARLIER}\n\n${earlier.map(recall).join("\n\n")}`,
    earlier.some((finding) => finding.state === "accepted") &&
      `The number stays with the original operation. Suppose finding 4 was excused only while A was the sole caller. B now shares the code and both break the rule.
- Report A first in "problems" with "earlier": 4, even if A is unchanged. Explain why the exception expired.
- Report B separately without a number. Leave 4 out of the "earlier" list.`,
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

export const describeProblem = ({ title, path, quote, problem, evidence, doneWhen }: Problem) => {
  const seen = evidence ? `See ${evidence.path}\n> ${evidence.quote.trim()}\n` : "";
  return `${title ? title + "\n" : ""}${path}\n> ${quote.trim()}\n${problem}\n${seen}Done when: ${doneWhen}`;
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
  problem: Problem & Pick<Finding, "replies">;
  previous?: Finding;
  why?: string;
  reason?: string;
};

export const checkQuestion = (
  contract: Contract,
  claims: Claim[],
  prior: Finding[],
  snapshot: Snapshot,
  changes: string,
): string =>
  page(
    rule(contract, snapshot),
    repair(changes),
    changes &&
      !claims[0]?.reason &&
      "Verify why each claim arises now, even if no reason was given. Include the specific evidence in goesWrong for each claim that stands.",
    priorDecisions(prior),
    ...claims.map(({ problem, previous, why, reason }, at) =>
      page(
        `# Finding ${at + 1}\n\n${describeProblem(problem)}`,
        previous && `Earlier finding\n${recall(previous)}`,
        why && `Why this was raised: ${why}`,
        changes &&
          !why &&
          !reason &&
          "No explanation for raising this now. Establish the missed evidence or changed premise yourself.",
        reason && `The author's reason: ${reason}`,
        reason &&
          problem.replies &&
          `Earlier replies:\n${problem.replies.map((past) => `- ${past.narrowed ? "Finding narrowed" : "Reason refused"} after "${past.reason}": ${past.why}`).join("\n")}`,
      ),
    ),
  );

export type Lookup = { tool: "read" | "search"; args: Record<string, string | number> };

const READ_LINES = 400;
/** Lines to show above and below a place that a reviewer would look at anyway. */
const AROUND = 30;
const PREVIEW_CHARS = 12_000;

// Distant mentions can bracket a whole file. Merge only neighboring excerpts.
function neighborhoods(found: Line[]) {
  const ranges: { from: number; to: number }[] = [];
  for (const { line } of found.toSorted((a, b) => a.line - b.line)) {
    const from = Math.max(1, line - AROUND);
    const to = line + AROUND;
    const last = ranges.at(-1);
    if (last && from <= last.to + 1) last.to = to;
    else ranges.push({ from, to });
  }
  return ranges;
}

function lookAhead(leftovers: Hint[], snapshot: Snapshot): string {
  const places = leftovers.flatMap(({ lines }) => lines);
  const byPath = Map.groupBy(places, ({ path }) => path);
  for (const { path } of snapshot.changes) byPath.delete(path);
  let preview = "";
  for (const [path, found] of byPath) {
    const lines = snapshot.read(path)?.split("\n");
    if (!lines) continue;
    preview = page(preview, `## ${path}`);
    for (const { from, to } of neighborhoods(found)) {
      preview = page(preview, numbered(lines, from, to - from + 1));
      if (preview.length > PREVIEW_CHARS)
        return page(
          '# Around those names\n\nTruncated excerpts. Use "read" for missing code.',
          excerpt(preview, PREVIEW_CHARS),
        );
    }
  }
  return page(
    preview &&
      "# Around those names\n\nThe code around each of the lines above that is in a file the change did not touch. There is no need to read it again.",
    preview,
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
  const from = Math.max(1, Number(args.from ?? 1));
  return numbered(text.split("\n"), from, READ_LINES);
}

function numbered(lines: string[], from: number, count: number) {
  const shown = lines.slice(from - 1, from - 1 + count);
  const rest = lines.length - (from - 1 + shown.length);
  const text = shown.map((line, at) => `${from + at} ${line.slice(0, 1000)}`).join("\n");
  return text + (rest > 0 ? `\n(${rest} more lines; read again with from=${from + shown.length})` : "");
}

export const digest = (...values: unknown[]): string =>
  new Bun.CryptoHasher("sha256").update(JSON.stringify(values)).digest("hex").slice(0, 24);
