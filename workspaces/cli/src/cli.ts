// Arguments, printed words and exit codes.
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
import { issueOf, type Heard, type Item } from "./coordinator.ts";
import { CannotRun, type Change, currentBranch, EVERYTHING, freeze, rootOf, type Snapshot } from "./git.ts";
import { type Caught, type Misread, TIMES, tryOut } from "./eval.ts";
import { serve } from "./serve.ts";
import { branchReview, type Finding, lock, type Scope, tenetFolder } from "./memory.ts";

const HELP = `tenet checks a change against the contracts in .contracts/.

  tenet [path...]          Review what changed since the main branch, committed or not
  tenet reply "<words>"    Answer issues and review the same paths and comparison again
  tenet rules [path]       Show the contracts, or the ones that govern a path
  tenet eval <contract>    Try a contract on changes that already landed
  tenet init               Add six starting contracts
  tenet serve              Show earlier runs in a browser: reviewers, findings, time and cost

  --version                Print the installed version
  --all                    Review the code as it stands, not only what changed
  --base <commit>          Compare with this commit instead
  --on <commit>            With eval: also try the change that the contract should have caught

Use the displayed issue number. Your reason goes to every finding in that issue.
  tenet reply "1 is fine because the queue already retries. What would settle 2?"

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
  if (command === "init") return init(cwd);
  if (command === "serve") {
    print(
      `Open ${serve(tenetFolder(rootOf(cwd))).url} to see the runs in this repository. Press Ctrl+C to stop.`,
    );
    return await new Promise<never>(() => {});
  }
  const reply = command === "reply" ? rest.join(" ").trim() : undefined;
  if (reply === "") throw new CannotRun(`Say something: tenet reply "1 is fine because ..."`);
  const root = rootOf(cwd);
  const inRepository = (path: string) => toRepository(root, cwd, path);
  if (command === "rules") {
    using snapshot = freeze(cwd);
    return rules(loadContracts(snapshot), snapshot, rest.map(inRepository));
  }
  const folder = tenetFolder(root);
  using _oneAtATime = lock(join(folder, "lock"));
  if (command === "eval") {
    if (rest.length > 1) throw new CannotRun("Use tenet eval <contract> [--on <commit>].");
    using snapshot = freeze(cwd);
    return await evaluate({ snapshot, contracts: loadContracts(snapshot), folder }, rest[0], values.on);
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
  const { changes, paths, reviews, uncovered } = review;
  const where = paths.length ? " under " + paths.join(", ") : "";
  const since = snapshot.base === EVERYTHING ? "" : " since " + snapshot.base;
  if (!reply) branch.remember(scope, snapshot.base);
  if (!changes.length) {
    const next = paths.length
      ? "Run tenet without paths to review the whole change."
      : "Edit a file and run tenet, or use tenet --all to check existing code.";
    print("Nothing to review" + where + since + ". No verdict. " + next);
    return NO_VERDICT;
  }
  if (snapshot.base !== EVERYTHING)
    for (const line of contractChanges(contracts, snapshot, changes)) print(line);
  if (uncovered.size) {
    const files =
      [...uncovered].slice(0, 3).join(", ") +
      (uncovered.size > 3 ? " and " + count(uncovered.size - 3, "more file") : "");
    if (reviews.size)
      print("No contract covers " + files + ". Run tenet rules to check coverage for the unreviewed paths.");
    else
      print(
        "No contract governs this change (" +
          files +
          "). Run tenet rules to check coverage." +
          unread(snapshot.paths),
      );
  }
  const memory = branch.history(scope);
  const report = await checkChange({ plan: review, memory, folder }, { stopAt: STOP_AFTER_MS, reply });
  present(report, commandLine(args), scope, cwd);
  return report.status;
}

function commandLine(args: string[]) {
  const quote = (arg: string) =>
    /^[A-Za-z0-9_./@=-]+$/.test(arg) ? arg : "'" + arg.replaceAll("'", "'\\''") + "'";
  return ["tenet", ...args.map(quote)].join(" ");
}

function present(report: Report, again: string, scope: Scope, cwd: string) {
  const {
    plan: { snapshot, changes, paths },
    open,
    closed,
    heard,
    clashes,
    questions,
    unfinished,
    accepted,
  } = report;
  for (const clash of clashes)
    print(
      `Possible conflict or overlap between ${clash.contracts.join(" and ")}. ${clash.problem} Edit the contracts with their owner. This notice does not block the review.`,
    );
  for (const f of report.moved)
    print(
      `Issue ${issueOf(f)} moved to ${f.path}, outside this review. It remains open. Run tenet to review the whole change.`,
    );
  if (heard) printReply(heard, report.plan.contracts);
  const stillOpen = new Set(open.map((item) => issueOf(item.findings[0]!)));
  for (const [number, findings] of Map.groupBy(closed, issueOf)) {
    const notes = findings.filter((f) => f.note);
    for (const f of notes)
      print(`Closed the ${f.contract} finding in ${f.path} (issue ${number}) because ${f.note}.`);
    if (!notes.length && !stillOpen.has(number)) print(`Issue ${number} fixed.`);
  }
  if (open.length) {
    print(
      count(open.length, "issue") +
        " in " +
        count(changes.length, "file") +
        (snapshot.base === EVERYTHING ? "" : " since " + snapshot.base),
    );
    print(issuePage(report).text);
  }
  if (questions) {
    print(`OPENROUTER_API_KEY is unset. Left to answer: ${count(unfinished.length, "question")}.`);
    print(`Give a fresh subagent this task: "Read ${questions} and do what it says."`);
    print("Then run " + again + ".");
  } else if (unfinished.length) printUnfinished(unfinished, again);
  else if (open.length) {
    const first = open[0]!;
    const flags = scope.base === EVERYTHING ? ["--all"] : scope.base ? ["--base", scope.base] : [];
    const rerun = commandLine([
      ...flags,
      ...paths.map((path) => relative(cwd, join(snapshot.root, path)) || "."),
    ]);
    print("\nAfter editing, run " + rerun + ".");
    if (!first.findings.every(refusedTwice))
      print(`To explain an exception, run tenet reply "${issueOf(first.findings[0]!)} is fine because ..."`);
  }
  print(summary(report));
  for (const finding of accepted)
    print(
      wrap(
        `Issue ${issueOf(finding)} (${finding.contract}) accepted${finding.checked ? "" : " without verification"}: ${finding.reason}`,
      ),
    );
}

/** Shows what one contract finds in changes that already landed. Whoever wrote it decides whether that is what they meant. */
async function evaluate(
  { snapshot, contracts, folder }: { snapshot: Snapshot; contracts: Contract[]; folder: string },
  name = "",
  on: string | undefined,
): Promise<number> {
  const contract = contracts.find(({ id, path }) => id === name || path === name);
  if (!contract) {
    const known = contracts.map(({ id }) => id).join("\n  ");
    throw new CannotRun(
      `${name ? `There is no contract called ${name}` : "Say which contract"}. These are:\n  ${known}`,
    );
  }
  if (!process.env.OPENROUTER_API_KEY)
    throw new CannotRun(
      `"tenet eval" asks models directly. Get a key at https://openrouter.ai, and set OPENROUTER_API_KEY to it.`,
    );
  const edit = snapshot.changes.find(({ path }) => path === contract.path);
  const before = edit && contractBefore(edit, snapshot);
  const old = before && { ...before, id: `${contract.id} (before)` };
  const others = contracts.filter((one) => one !== contract);
  const trial = { snapshot, folder, contract, old, others };
  const { misread, named, seen, unfinished, cost } = await tryOut(trial, { on, stopAt: STOP_AFTER_MS });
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
  if (unfinished.length > 0)
    printUnfinished(unfinished, commandLine(["eval", name, ...(on ? ["--on", on] : [])]));
  else
    print(
      "\nIf you would not act on one of these findings, or one is missing, edit the contract and run this again. Only its new words are asked about.",
    );
  print(`\n(${Math.round(performance.now() / 1000)} s, $${cost.toFixed(2)})`);
  return unfinished.length > 0 || !governs ? NO_VERDICT : KEPT;
}

function printUnfinished(unfinished: Report["unfinished"], again: string) {
  print(`\nNot finished: ${unfinished.map(({ name }) => name).join(", ")}`);
  for (const why of new Set(unfinished.map((one) => one.why))) print(`  ${why.slice(0, 300)}`);
  print(`To continue, run ${again}.`);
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

/** The decision on each reason, and an answer to everything else in the reply. */
function printReply({ judged, answer }: Heard, contracts: Contract[]) {
  for (const { finding, verdict } of judged) {
    if ("unfinished" in verdict) continue;
    const name = `Issue ${issueOf(finding)} (${finding.contract})`;
    const { stands, why, exception } = verdict;
    if (stands) {
      // A reason can be refused while a reviewer sees that the code was fixed as well.
      if (finding.state === "open") print(`\n${name} is still open. See "Refused" below.`);
      continue;
    }
    if (finding.checked) print(wrap(why, ""));
    const path = contracts.find(({ id }) => id === finding.contract)?.path;
    if (exception)
      print(
        `   If this holds elsewhere too, add it under "## Exceptions" in ${path}:\n   - ${exception.replace(/^- */, "")}`,
      );
  }
  if (answer) print(`\n${wrap(answer, "")}`);
}

/** Everything that needs work, last on the page and short enough that no agent cuts it. */
export function issuePage({ open, unfinished, plan }: Pick<Report, "open" | "unfinished" | "plan">) {
  let left = MAX_OUTPUT;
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
    const shown = text.length <= left || item === open[0];
    left -= text.length;
    return { item, text, shown };
  });
  const lines = issues.filter((issue) => issue.shown).map((issue) => issue.text);
  const deferred = open.length - lines.length;
  if (deferred) lines.push(`${count(deferred, "more issue")}. Settle these first.`);
  return { issues, text: lines.map((line) => "\n" + line).join("\n") };
}

function describe({ findings, title, problem, doneWhen }: Item, waiting: string[], snapshot: Snapshot) {
  const first = findings[0]!;
  const lines = [issueOf(first) + ". " + (title || first.title || first.contract)];
  const sources = new Set<string>();
  for (const finding of findings) {
    const doubt = waiting.includes(finding.contract)
      ? " (review incomplete)"
      : !finding.confirmed
        ? " (unconfirmed)"
        : "";
    sources.add("   " + place(finding, snapshot) + doubt + "\n   > " + firstLine(finding.quote));
    if (finding.evidence)
      sources.add("   See " + place(finding.evidence, snapshot) + "  " + firstLine(finding.evidence.quote));
  }
  lines.push(...sources, wrap(problem), wrap("Done when: " + doneWhen));
  if (title || first.title || findings.length > 1)
    lines.push("   " + [...new Set(findings.map((f) => f.contract))].join(" · "));
  for (const { refused } of findings)
    for (const past of refused ?? []) lines.push(wrap(`Refused: "${past.reason}" ${past.why}`));
  if (findings.every(refusedTwice))
    lines.push("   Fix it or ask the contract owner. Two reasons were refused.");
  return lines.join("\n");
}

/** A checker gives way to someone who keeps rewording a reason, and that settles nothing. */
const refusedTwice = ({ refused = [] }: Finding) => refused.length > 1;

const firstLine = (quote: string) => quote.trim().split("\n")[0]?.trim() ?? "";

/** Path and line of a quote, or only the path when the line was removed. */
function place({ path, quote }: { path: string; quote: string }, { read }: Snapshot): string {
  const lines = (read(path) ?? "").split("\n");
  const line = lines.findIndex((text) => text.includes(firstLine(quote)));
  return line < 0 ? path : `${path}:${line + 1}`;
}

function wrap(text: string, indent = "   "): string {
  return Bun.wrapAnsi(text.replaceAll(/\s+/g, " ").trim(), 96).replaceAll(/^/gm, indent);
}

/** The line that goes in the pull request. The accepted reasons follow it, for whoever merges. */
export function summary(
  { results, open, unfinished, accepted, plan, cost, handoff }: Report,
  seconds = performance.now() / 1000,
): string {
  const { snapshot, paths, changes } = plan;
  const parts: string[] = [];
  if (paths.length || snapshot.base === EVERYTHING)
    parts.push(
      (snapshot.base === EVERYTHING ? "All files" : "Changes") + " under " + (paths.join(", ") || "."),
    );
  if (snapshot.base !== EVERYTHING && paths.length) parts.push("since " + snapshot.base);
  if (unfinished.length) parts.push(count(unfinished.length, "question") + " unfinished");
  else if (open.length) parts.push(count(open.length, "open issue"));
  else if (!results.length) parts.push("No verdict");
  else if (accepted.length)
    parts.push(count(results.length, "contract") + " checked", count(accepted.length, "exception"));
  else
    parts.push(
      "✓ " + (results.length === 1 ? "1 contract" : "All " + results.length + " contracts") + " passed",
    );
  if (plan.uncovered.size) parts.push(plan.uncovered.size + " uncovered");
  if (handoff) parts.push("subagent review");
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

function rules(contracts: Contract[], { paths: all }: Snapshot, paths: string[]): number {
  const governing = contracts.filter(
    ({ governs }) =>
      paths.length === 0 ||
      paths.some((under) => governs(under) || [...all].some((path) => isUnder(path, under) && governs(path))),
  );
  for (const one of governing)
    print(
      paths.length > 0
        ? `[${one.id}]\n${one.text}\n`
        : `${one.id}\n  ${one.title}\n  applies: ${one.applies.join(", ")}`,
    );
  if (!paths.length) for (const line of unmatched(governing, all)) print(line);
  const none = paths.length > 0 ? "No contract governs that." : `There are no contracts. Try "tenet init".`;
  if (governing.length === 0) print(none + unread(all));
  return KEPT;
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
  print("Run tenet rules to see what applies. Edit a file, then run tenet.");
  return KEPT;
}

const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? "" : "s"}`;
const toRepository = (root: string, cwd: string, path: string) =>
  relative(root, resolve(cwd, path)).replaceAll(sep, "/");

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
