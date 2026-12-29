// Arguments, printed words and exit codes.
import { rmSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { version } from "../../../package.json";
import { plan, isUnder } from "./plan.ts";
import { parseArgs } from "node:util";
import everyFileHasAHome from "../../../.contracts/every-file-has-a-home.md" with { type: "text" };
import oneWayToDoEachJob from "../../../.contracts/one-way-to-do-each-job.md" with { type: "text" };
import nothingLeftBehind from "../../../.contracts/nothing-left-behind.md" with { type: "text" };
import everyContractCanBeBroken from "../../../.contracts/every-contract-can-be-broken.md" with { type: "text" };
import noOptionWithoutACaller from "../../../.contracts/no-option-without-a-caller.md" with { type: "text" };
import codeReadsAsExpected from "../../../.contracts/code-reads-as-expected.md" with { type: "text" };
import { checkChange, type Report } from "./check.ts";
import { type Contract, governed, isContractPath, loadContracts, parseContract } from "./contracts.ts";
import type { Heard, Item } from "./coordinator.ts";
import { issueOf } from "./findings.ts";
import { CannotRun, type Change, currentBranch, EVERYTHING, freeze, rootOf, type Snapshot } from "./git.ts";
import { type Caught, type Misread, TIMES, tryOut } from "./eval.ts";
import { requireAccess } from "./reviewer.ts";
import { serve } from "./serve.ts";
import { branchReview, type Finding, lock, type Scope, tenetFolder, writeText } from "./memory.ts";

const HELP = `tenet checks a change against the contracts in .contracts/.
Every command except --help and --version needs a valid OPENROUTER_API_KEY.

  tenet [path...]          Review what changed since the main branch, committed or not
  tenet reply "<words>"    Answer issues and review the same paths and comparison again
  tenet rules [path...]    List rules for the given paths, or all rules
  tenet eval <contract>    Try a contract on changes that already landed
  tenet init               Add six starting contracts
  tenet serve              Show earlier runs in a browser: reviewers, findings, time and cost

  --version                Print the installed version
  --all                    Review the code as it stands, not only what changed
  --base <commit>          Compare with this commit instead
  --on <commit>            With eval: also try the change that the contract should have caught

Use the displayed issue number. A reply checks your edits too.
Your reason goes to each finding in that issue that still needs a fix.
  tenet reply "In 1, the queue retries failed jobs. What would settle 2?"

Exit codes: 0 review passed, 1 something needs you, 2 no verdict.`;

const SEE_HELP = `Run "tenet --help" for the commands and options.`;

const KEPT = 0;

const NO_VERDICT = 2;
/** Coding agents often stop a command at two minutes. */
const STOP_AFTER_MS = 110_000;
const MAX_OUTPUT = 7_000;

const print = (text = "") => process.stdout.write(`${text}\n`);

export async function main(args: string[], cwd: string): Promise<number> {
  const { values, positionals } = parseArgs({
    // A reply can be a list, and "- 1 is fine" is not an option.
    args: args.map((arg) => arg.replace(/^-(?=[^-].*\s)/s, " -")),
    allowPositionals: true,
    options: {
      all: { type: "boolean" },
      base: { type: "string" },
      on: { type: "string" },
      version: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.version) {
    print("tenet " + version);
    return KEPT;
  }
  if (values.help) {
    print(HELP);
    return KEPT;
  }
  const [command = "", ...rest] = positionals;
  if (values.on !== undefined && command !== "eval")
    throw new CannotRun("Use --on with tenet eval <contract> --on <commit>.");
  if (values.all && values.base !== undefined) throw new CannotRun("Choose --all or --base <commit>.");
  if (
    ["reply", "eval", "init", "serve", "rules"].includes(command) &&
    (values.all || values.base !== undefined)
  )
    throw new CannotRun("Use --all or --base with tenet [path...]. Replies use the previous review.");
  const reply = command === "reply" ? rest.join(" ").trim() : undefined;
  if (reply === "")
    throw new CannotRun('Include a question or reason. Try tenet reply "What would settle 1?"');
  if (command === "eval" && rest.length !== 1)
    throw new CannotRun("Use tenet eval <contract> [--on <commit>].");

  await requireAccess();
  if (command === "init") return init(cwd);
  if (command === "serve") {
    print(
      `Open ${serve(tenetFolder(rootOf(cwd))).url} to see the runs in this repository. Press Ctrl+C to stop.`,
    );
    return await new Promise<never>(() => {});
  }
  const root = rootOf(cwd);
  const inRepository = (path: string) => toRepository(root, cwd, path);
  if (command === "rules") {
    using snapshot = freeze(cwd);
    print(rulesForPaths(snapshot, rest.map(inRepository), cwd));
    return KEPT;
  }
  const folder = tenetFolder(root);
  using _oneAtATime = lock(join(folder, "lock"));
  if (command === "eval") {
    using snapshot = freeze(cwd);
    return await evaluate({ snapshot, folder, cwd }, rest[0]!, values.on);
  }

  const branch = branchReview(folder, currentBranch(root));
  const base = values.all ? EVERYTHING : values.base;
  const scope: Scope = reply
    ? branch.resume()
    : { paths: positionals.map(inRepository).filter(Boolean), ...(base !== undefined ? { base } : {}) };
  using snapshot = freeze(cwd, scope.comparison ?? scope.base);
  const contracts = loadContracts(snapshot);
  if (!reply) {
    const known = [...snapshot.paths, ...snapshot.changes.map(({ path }) => path)];
    const wrong = scope.paths.find((under) => !known.some((path) => isUnder(path, under)));
    if (wrong) throw new CannotRun(`There is no file, folder or command called "${wrong}". ${SEE_HELP}`);
  }
  const review = plan(snapshot, contracts, scope.paths);
  const { changes, paths, uncovered } = review;
  if (!reply) branch.remember(scope, snapshot.base);
  const { memory, warning } = branch.history(scope);
  if (warning) print(warning);
  const flags = scope.base === EVERYTHING ? ["--all"] : scope.base ? ["--base", scope.base] : [];
  const report = await checkChange({ plan: review, memory, folder }, { stopAt: STOP_AFTER_MS, reply });
  if (report.unfinished.length)
    printUnfinished(
      report.unfinished,
      commandLine(report.unfinished.some((one) => one.wholeChange) ? flags : args),
    );
  else if (!changes.length) {
    const where = paths.length ? " under " + paths.join(", ") : "";
    const since = snapshot.base === EVERYTHING ? "" : " since " + snapshot.base;
    const next = paths.length
      ? `Run ${commandLine(flags)} to review without a path filter.`
      : "Edit a file and run tenet, or use tenet --all to check existing code.";
    print("Nothing to review" + where + since + ". No verdict. " + next);
  }
  if (snapshot.base !== EVERYTHING)
    for (const line of contractChanges(contracts, snapshot, changes)) print(line);
  if (uncovered.size) {
    const files =
      [...uncovered].slice(0, 3).map(fromRepository(root, cwd)).join(", ") +
      (uncovered.size > 3 ? " and " + count(uncovered.size - 3, "more file") : "");
    const next = contracts.length
      ? "Review uncovered files yourself. Check coverage with tenet rules <path>."
      : "Run tenet init to add starter contracts.";
    print("No contract covers " + files + ". " + next + (review.reviews.size ? "" : unread(snapshot.paths)));
  }
  present(report, flags, cwd, issuesFile(folder));
  return report.status;
}

function commandLine(args: string[]) {
  const quote = (arg: string) =>
    /^[A-Za-z0-9_./@=-]+$/.test(arg) ? arg : "'" + arg.replaceAll("'", "'\\''") + "'";
  return ["tenet", ...args.map(quote)].join(" ");
}

export const issuesFile = (folder: string) => join(folder, "issues.txt");

function present(report: Report, flags: string[], cwd: string, issuesFile: string) {
  const {
    plan: { snapshot, changes, paths },
    open,
    closed,
    heard,
    clashes,
    unfinished,
    accepted,
  } = report;
  for (const clash of clashes)
    print(
      `Possible conflict or overlap between ${clash.contracts.join(" and ")}. ${clash.problem} Edit the contracts with their owner. This notice does not block the review.`,
    );
  for (const f of report.moved)
    print(
      `Issue ${issueOf(f)} moved to ${f.path}, outside this review. It remains open.` +
        (unfinished.length ? "" : ` Run ${commandLine(flags)} to include it.`),
    );
  if (heard) printReply(heard, report.plan.contracts);
  for (const f of closed)
    if (f.note)
      print(
        `Closed the ${f.contract} finding in ${f.path} (issue ${issueOf(f)}) because ${f.note.replace(/[.]$/, "")}.`,
      );
  if (changes.length) print(summary(report));
  for (const finding of accepted)
    print(
      wrap(
        `Issue ${issueOf(finding)} (${finding.contract}, ${finding.path}) accepted${finding.checked ? "" : " without verification"}: ${finding.reason}`,
      ),
    );
  const page = issuePage(report);
  if (page.full) writeText(issuesFile, page.full);
  else rmSync(issuesFile, { force: true });
  if (open.length) {
    print(page.text);
    if (page.full) {
      print(
        `\nRead ${relative(cwd, issuesFile)} before editing. It lists every issue in full. Start at the top.`,
      );
    }
  }
  if (open.length && !unfinished.length) {
    const rerun = commandLine([...flags, ...paths.map(fromRepository(snapshot.root, cwd))]);
    const first = open.find((item) => item.findings.some((f) => report.plan.includes(f) && !refusedTwice(f)));
    print(`\nAfter editing, run ${rerun}.`);
    if (first)
      print(
        `For a question or exception, tenet reply "${issueOf(first.findings[0]!)} ..." also checks your edits.`,
      );
  }
}

/** Shows what one contract finds in changes that already landed. Whoever wrote it decides whether that is what they meant. */
async function evaluate(
  { snapshot, folder, cwd }: { snapshot: Snapshot; folder: string; cwd: string },
  name: string,
  on: string | undefined,
): Promise<number> {
  const contracts = loadContracts(snapshot);
  const file = toRepository(snapshot.root, cwd, name);
  const contract =
    contracts.find(({ path }) => path === file) ??
    contracts.find(({ id, path }) => id === name || path === name);
  if (!contract) {
    if (!contracts.length)
      throw new CannotRun("No contracts found. Run tenet init or add a contract in .contracts/.");
    const known = contracts.map(({ id }) => id).join("\n  ");
    throw new CannotRun(`There is no contract called ${name}. Available contracts\n  ${known}`);
  }
  const edit = snapshot.changes.find(({ path }) => path === contract.path);
  const before = edit && contractBefore(edit, snapshot);
  const old = before && { ...before, id: `${contract.id} (before)` };
  const others = contracts.filter((one) => one !== contract);
  const trial = { snapshot, folder, contract, old, others };
  const { misread, named, seen, unfinished, cost } = await tryOut(trial, { on, stopAt: STOP_AFTER_MS });
  if (unfinished.length > 0)
    printUnfinished(unfinished, commandLine(["eval", name, ...(on ? ["--on", on] : [])]));
  if (misread) printMisread(misread);
  const governs = !named || governed(contract, named.snapshot.changes).length > 0;
  if (named) printCaught(named, { on, contract, old, governs });
  const found = seen.flatMap(({ findings }) => findings);
  const earlier = seen.reduce((sum, one) => sum + one.before, 0);
  const without = old ? `, and ${earlier} with the wording before your edit` : "";
  if (seen.length > 0)
    print(
      `\nThe last ${count(seen.length, "other change")} to files it governs, read once each: ${count(found.length, "finding")}${without}.`,
    );
  else if (unfinished.length === 0)
    print(
      "\nNo other change to a file it governs was found here, so you do not know yet what else it says. After a shallow clone, run git fetch --unshallow and try again.",
    );
  for (const { commit, title, findings, snapshot: change } of seen)
    for (const one of findings)
      print(`\n${commit} ${title}\n${describeLanded({ ...one, findings: [one] }, change)}`);
  if (!unfinished.length)
    print(
      "\nIf you would not act on one of these findings, or one is missing, edit the contract and run this again. Only its new words are asked about.",
    );
  print(`\n(${Math.round(performance.now() / 1000)} s, $${cost.toFixed(2)})`);
  return unfinished.length > 0 || !governs ? NO_VERDICT : KEPT;
}

function printUnfinished(unfinished: Report["unfinished"], again: string) {
  print(`Not finished. No answer for ${unfinished.map(({ name }) => name).join(", ")}.`);
  for (const why of new Set(unfinished.map((one) => one.why))) print(`  ${why.slice(0, 300)}`);
  print(`\nTo continue, run\n  ${again}`);
}

/** The examples that did not show a fresh reader what they are there to show. */
function printMisread(misread: Misread[]) {
  print(
    misread.length > 0
      ? "Someone who was not told which examples are bad took some for the opposite. Change the example, or the rule, until its words decide it:"
      : "Its examples show what they are meant to show.",
  );
  for (const { name, isBad, text, why } of misread) {
    const code = text.split("\n").find((line) => line.startsWith("    ")) ?? text;
    print(
      `\n${name} was taken for one that ${isBad ? "keeps" : "breaks"} the rule\n   > ${firstLine(code)}\n${wrap(why)}`,
    );
  }
}

/** What this contract found in the change named with --on, and where the others found something else. */
function printCaught(
  { snapshot, caught, elsewhere }: Caught,
  {
    on,
    contract,
    old,
    governs,
  }: { on: string | undefined; contract: Contract; old: Contract | undefined; governs: boolean },
) {
  print(
    governs
      ? `\n${on}, read ${TIMES} times: ${count(caught.length, "finding")}.`
      : `\nThe contract governs no file in ${on}, so nobody asked about it there. If it should, widen "applies", which is now: ${contract.applies.join(", ")}`,
  );
  const without = old ? "With the wording before your edit" : "Without this contract";
  for (const { now, before, ...item } of caught)
    print(
      `\n${describeLanded(item, snapshot)}\n   Found ${now} times of ${TIMES}. ${without}: ${before} of ${TIMES}.`,
    );
  if (elsewhere.length === 0) return;
  print(
    `\nOther contracts have ${count(elsewhere.length, "finding")} there, so this one need not say it again:`,
  );
  for (const { findings } of elsewhere) {
    const names = new Set(findings.map((one) => one.contract));
    print(`   ${place(findings[0]!, snapshot)}  ${[...names].join(", ")}`);
  }
}

/** A problem in a change that landed: every place where it was seen, and what is wrong. */
function describeLanded({ findings, problem }: Omit<Item, "doneWhen">, snapshot: Snapshot): string {
  const places = new Map(findings.map((one) => [place(one, snapshot), firstLine(one.quote)]));
  return [...[...places].map(([at, line]) => `${at}\n   > ${line}`), wrap(problem)].join("\n");
}

/** The contract that a changed file held before the change. */
function contractBefore({ path, from = path }: Change, { readBase }: Snapshot): Contract | undefined {
  const old = isContractPath(from) ? parseContract(from, readBase(from) ?? "") : undefined;
  return typeof old === "object" ? old : undefined;
}

/** Open findings include the checker's answer in the report. */
function printReply({ judged, answer }: Heard, contracts: Contract[]) {
  for (const { finding, verdict } of judged) {
    if ("unfinished" in verdict || verdict.stands) continue;
    const { why, exception } = verdict;
    if (finding.checked) print(wrap(why, ""));
    const path = contracts.find(({ id }) => id === finding.contract)?.path;
    if (exception)
      print(
        `   If this holds elsewhere too, add it under "## Exceptions" in ${path}:\n   - ${exception.replace(/^- */, "")}`,
      );
  }
  if (answer) print(`\n${wrap(answer, "")}`);
}

/** Keep each diagnosis intact. A long report gets a short index and a complete copy. */
export function issuePage({ open, unfinished, plan }: Pick<Report, "open" | "unfinished" | "plan">) {
  const waiting = unfinished.map(({ name }) => name);
  const issues = open.map((item) => {
    const text = [
      describe(item, waiting, plan.snapshot),
      ...item.findings
        .filter((f) => !plan.includes(f))
        .map(
          (f) => `   ${f.contract} no longer covers ${f.path}. Restore coverage to check this open issue.`,
        ),
    ].join("\n");
    return { item, text };
  });
  const full = issues.map(({ text }) => "\n" + text).join("\n");
  if (full.length <= MAX_OUTPUT) return { issues, text: full, full: undefined };

  // Stop at the first diagnosis that won't fit. A shorter one never jumps the queue.
  const lines: string[] = [];
  let left = MAX_OUTPUT - 100; // Leave room for the index heading and omitted count.
  for (const { text } of issues) {
    if (text.length + 2 > left) break;
    lines.push("\n" + text);
    left -= text.length + 2;
  }
  const rest = issues.slice(lines.length);
  lines.push("\n" + count(rest.length, lines.length ? "more issue" : "issue") + " without details here");
  let omitted = rest.length;
  for (const { item } of rest) {
    const first = item.findings[0]!;
    const title = firstLine(issueTitle(item));
    const label = title.length > 90 ? title.slice(0, 89) + "…" : title;
    const line = `${issueOf(first)}. ${label} · ${first.path}`;
    if (line.length + 1 > left) break;
    lines.push(line);
    left -= line.length + 1;
    omitted--;
  }
  if (omitted) lines.push(`${omitted} of these did not fit in the index.`);
  return { issues, text: lines.join("\n"), full };
}

function warning(finding: Finding, waiting: string[]) {
  return waiting.includes(finding.contract) ? " (review incomplete)" : "";
}

function issueTitle({ title, findings }: Item) {
  const first = findings[0]!;
  return title || first.title || first.contract;
}

function describe(item: Item, waiting: string[], snapshot: Snapshot) {
  const { findings, title, problem, doneWhen } = item;
  const first = findings[0]!;
  const lines = [issueOf(first) + ". " + issueTitle(item)];
  const sources = new Set<string>();
  for (const finding of findings) {
    sources.add(
      "   " + place(finding, snapshot) + warning(finding, waiting) + "\n   > " + firstLine(finding.quote),
    );
    if (finding.evidence)
      sources.add("   See " + place(finding.evidence, snapshot) + "  " + firstLine(finding.evidence.quote));
  }
  lines.push(...sources, wrap(problem), wrap("Done when: " + doneWhen));
  if (title || first.title || findings.length > 1)
    lines.push("   " + [...new Set(findings.map((f) => f.contract))].join(" · "));
  for (const { replies, contract } of findings) {
    const latest = replies?.at(-1);
    if (!latest) continue;
    const rule = findings.length > 1 ? ` (${contract})` : "";
    lines.push(wrap(`${latest.narrowed ? "Narrowed" : "Refused"}${rule}: ${latest.why}`));
  }
  if (findings.every(refusedTwice)) lines.push("   " + ownerDecision);
  return lines.join("\n");
}

export const ownerDecision = "Fix it or ask the contract owner. Two reasons were refused.";

/** A checker gives way to someone who keeps rewording a reason, and that settles nothing. */
const refusedTwice = ({ replies = [] }: Finding) =>
  replies.length > 1 && replies.slice(-2).every((reply) => !reply.narrowed);

const firstLine = (quote: string) => quote.trim().split("\n")[0]?.trim() ?? "";

/** A removed or repeated quote cannot identify one current line. */
function place({ path, quote }: { path: string; quote: string }, { read }: Snapshot): string {
  const source = read(path) ?? "";
  const words = quote.trim();
  const at = source.indexOf(words);
  if (!words || at < 0 || at !== source.lastIndexOf(words)) return path;
  return `${path}:${source.slice(0, at).split("\n").length}`;
}

function wrap(text: string, indent = "   "): string {
  return Bun.wrapAnsi(text.replaceAll(/\s+/g, " ").trim(), 96).replaceAll(/^/gm, indent);
}

/** The line that goes in the pull request. The accepted reasons follow it, for whoever merges. */
export function summary(
  { results, open, fixed, unfinished, accepted, plan, cost }: Report,
  seconds = performance.now() / 1000,
): string {
  const { snapshot, paths, changes } = plan;
  const parts: string[] = [];
  if (fixed.length === 1) parts.push(`Issue ${fixed[0]} fixed`);
  if (fixed.length > 1) parts.push(count(fixed.length, "issue") + " fixed");
  if (open.length) parts.push(count(open.length, "open issue"));
  if (unfinished.length) parts.push(count(unfinished.length, "question") + " unfinished");
  else if (open.length) parts.push(count(results.length, "contract"));
  else if (!results.length) parts.push("No verdict");
  else if (accepted.length)
    parts.push(count(results.length, "contract") + " checked", count(accepted.length, "exception"));
  else
    parts.push(
      "✓ " + (results.length === 1 ? "1 contract" : "All " + results.length + " contracts") + " passed",
    );
  const where = paths.length ? " under " + paths.join(", ") : "";
  if (snapshot.base === EVERYTHING) parts.push("all files" + where);
  else parts.push((paths.length ? "changes" + where : "whole change") + " since " + snapshot.base);
  if (plan.uncovered.size) parts.push(plan.uncovered.size + " uncovered");
  parts.push(count(changes.length, "file"), Math.round(seconds) + "s");
  if (cost > 0) parts.push("$" + cost.toFixed(2));
  parts.push("tree " + snapshot.tree.slice(0, 7));
  return parts.join(" · ");
}

/** Rules that this change adds, edits or removes. Whoever merges should see them. */
function contractChanges(contracts: Contract[], snapshot: Snapshot, changes: Change[]): string[] {
  const edited: Contract[] = [];
  const lines = changes.flatMap((change) => {
    const { path, from = path, status } = change;
    const before = contractBefore(change, snapshot);
    const now = contracts.find((contract) => contract.path === path);
    if (!before && !now)
      return status === "added" && isContractPath(path)
        ? [`${path} is not a contract yet. Begin it with three lines: "---", "applies: src/**" and "---".`]
        : [];
    // A file that moves out of its folder, or loses the lines that say what it governs, is no contract any more.
    const verb = !before ? "adds" : !now ? "removes" : from === path ? "edits" : "renames";
    if (now) edited.push(now);
    return [`This change ${verb} the contract ${now ? path : from}.`];
  });
  return [...lines, ...unmatched(edited, snapshot.paths)];
}

function unmatched(contracts: Contract[], paths: Set<string>): string[] {
  const files = [...paths];
  const idle = contracts.filter((rule) => !files.some(rule.governs));
  return idle.length
    ? [
        `No files match ${idle.map((rule) => rule.id).join(", ")}. Check the "applies" patterns in these contracts.`,
      ]
    : [];
}

/** A contract of the first Tenet looks like one of these, and nobody would notice that it is not read. */
function unread(paths: Set<string>): string {
  const old = [...paths].find((path) => /(^|\/)\.contracts\/[^/]+\/CONTRACT\.md$/.test(path));
  return old ? `\n${old} is for the first Tenet. This one reads .contracts/<name>.md.` : "";
}

export function rulesForPaths(snapshot: Snapshot, paths: string[], cwd: string) {
  const contracts = loadContracts(snapshot);
  if (!paths.length) {
    if (!contracts.length) return `There are no contracts. Try "tenet init".` + unread(snapshot.paths);
    const catalog = contracts.map(
      ({ id, title, applies }) => `${id}\n  ${title}\n  applies: ${applies.join(", ")}`,
    );
    return [...catalog, ...unmatched(contracts, snapshot.paths)].join("\n");
  }
  const selected = (path: string) => paths.some((under) => isUnder(path, under));
  const existing = [...snapshot.paths].filter(selected);
  const changes = snapshot.changes.filter(({ path, from }) => selected(path) || (from && selected(from)));
  const governing = contracts.filter(
    (rule) => paths.some(rule.governs) || existing.some(rule.governs) || governed(rule, changes).length > 0,
  );
  const local = fromRepository(snapshot.root, cwd);
  const renames = changes.flatMap(({ path, from }) => (from ? [`${local(from)} → ${local(path)}`] : []));
  const lines = governing.map(({ title, path }) => `${title}\n  ${local(path)}`);
  if (!lines.length) lines.push("No contract governs that." + unread(snapshot.paths));
  if (renames.length) lines.unshift(`Checking both paths of each rename:\n${renames.join("\n")}\n`);
  return lines.join("\n");
}

/** Tenet's own contracts, which are also the ones it gives away. */
export function startingContracts(moduleMap = "") {
  return {
    "every-file-has-a-home": everyFileHasAHome.replace(
      /^\| Module \| Job \|\n(?:\|.*\n)+\n/m,
      () => moduleMap,
    ),
    "one-way-to-do-each-job": oneWayToDoEachJob,
    "nothing-left-behind": nothingLeftBehind,
    "no-option-without-a-caller": noOptionWithoutACaller,
    "code-reads-as-expected": codeReadsAsExpected,
    "every-contract-can-be-broken": everyContractCanBeBroken,
  };
}
async function init(cwd: string): Promise<number> {
  let added = 0;
  for (const [name, text] of Object.entries(startingContracts())) {
    const file = Bun.file(join(cwd, ".contracts", name + ".md"));
    if (await file.exists()) continue;
    await file.write(text);
    added++;
  }
  print(
    added
      ? "Added " + count(added, "contract") + " in .contracts/."
      : "All starter contracts are already present.",
  );
  print("Run tenet rules <path> to see what applies. Edit a file, then run tenet.");
  return KEPT;
}

const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? "" : "s"}`;
const toRepository = (root: string, cwd: string, path: string) =>
  relative(root, resolve(cwd, path)).replaceAll(sep, "/");
const fromRepository = (root: string, cwd: string) => (path: string) =>
  relative(cwd, join(root, path)) || ".";

if (import.meta.main) {
  let exitCode = NO_VERDICT;
  // Whoever reads this may stop early, as "head" does. What the reviewers answered is kept all the same.
  process.stdout.on("error", () => {});
  // Leaving through the usual door clears the temporary folder.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
    process.on(signal, () => process.exit(exitCode));
  try {
    exitCode = await main(Bun.argv.slice(2), process.cwd());
  } catch (error) {
    // What was typed can be wrong, and so can the repository. Anything else is a mistake in Tenet, and is shown in full.
    const { code = "", message } = error as { code?: string; message: string };
    if (code.startsWith("ERR_PARSE_ARGS")) console.error(`${message.split(". ")[0]}. ${SEE_HELP}`);
    else console.error(error instanceof CannotRun ? message : error);
  }
  // Connections to the model provider stay open for about three seconds after the last answer. Nobody should wait for them.
  await new Promise((written) => process.stdout.write("", written));
  process.exit(exitCode);
}
