// Arguments, printed words and exit codes.
import { join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import everyFileHasAHome from "../.contracts/every-file-has-a-home.md" with { type: "text" };
import oneWayToDoEachJob from "../.contracts/one-way-to-do-each-job.md" with { type: "text" };
import nothingLeftBehind from "../.contracts/nothing-left-behind.md" with { type: "text" };
import everyContractCanBeBroken from "../.contracts/every-contract-can-be-broken.md" with { type: "text" };
import noOptionWithoutACaller from "../.contracts/no-option-without-a-caller.md" with { type: "text" };
import codeReadsAsExpected from "../.contracts/code-reads-as-expected.md" with { type: "text" };
import { checkChange, type Report, type Run } from "./check.ts";
import { type Contract, governed, isContractPath, loadContracts, parseContract } from "./contracts.ts";
import type { Heard, Item } from "./coordinator.ts";
import { CannotRun, type Change, currentBranch, EVERYTHING, freeze, rootOf, type Snapshot } from "./git.ts";
import { type Caught, type Misread, TIMES, tryOut } from "./eval.ts";
import { serve } from "./serve.ts";
import { type Finding, lock, Memory, tenetFolder } from "./memory.ts";

const HELP = `tenet checks a change against the contracts in .contracts/.

  tenet [path...]          Review what changed since the main branch, committed or not
  tenet reply "<words>"    Answer the findings in your own words, and review again
  tenet rules [path]       Show the contracts, or the ones that govern a path
  tenet eval <contract>    Try a contract on changes that already landed
  tenet init               Add six starting contracts
  tenet serve              Show earlier runs in a browser: reviewers, findings, time and cost

  --all                    Review the code as it stands, not only what changed
  --base <commit>          Compare with this commit instead
  --on <commit>            With eval: also try the change that the contract should have caught

A reply can say why a finding is fine, or ask about one:
  tenet reply "1 is fine because the queue already retries. What would settle 2?"

Exit codes: 0 all kept, 1 something needs you, 2 no verdict.`;

const SEE_HELP = `Run "tenet --help" for the commands and options.`;

const KEPT = 0;
const NEEDS_YOU = 1;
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
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    print(HELP);
    return KEPT;
  }
  const [command = "", ...rest] = positionals;
  if (command === "init") return init(cwd);
  if (command === "serve") {
    print(
      `Open ${serve(tenetFolder(rootOf(cwd))).url} to see the runs in this repository. Press Ctrl+C to stop.`,
    );
    return await new Promise<never>(() => {});
  }
  const reply = command === "reply" ? rest.join(" ").trim() : undefined;
  if (reply === "") throw new CannotRun(`Say something: tenet reply "1 is fine because ..."`);
  const snapshot = freeze(cwd, values.all ? EVERYTHING : values.base);
  const contracts = loadContracts(snapshot);
  const inRepository = (path: string) => toRepository(snapshot.root, cwd, path);
  if (command === "rules") return rules(contracts, snapshot, rest.map(inRepository));
  const folder = tenetFolder(snapshot.root);
  using _oneAtATime = lock(join(folder, "lock"));
  if (command === "eval") return await evaluate({ snapshot, contracts, folder }, rest[0], values.on);
  const memory = new Memory(folder, currentBranch(snapshot.root) + (values.all ? "@all" : ""));
  const paths = reply === undefined ? positionals.map(inRepository) : [];
  const known = [...snapshot.paths, ...snapshot.changes.map(({ path }) => path)];
  const wrong = paths.findIndex((under) => !known.some((path) => isUnder(path, under)));
  if (wrong >= 0)
    throw new CannotRun(`There is no file, folder or command called "${positionals[wrong]}". ${SEE_HELP}`);
  return await check({ snapshot, contracts, memory, folder }, paths, reply);
}

async function check(run: Run, paths: string[], reply: string | undefined): Promise<number> {
  const { snapshot, contracts } = run;
  const changes = snapshot.changes.filter(
    ({ path }) => paths.length === 0 || paths.some((under) => isUnder(path, under)),
  );
  const { base } = snapshot;
  const since = base === EVERYTHING ? "" : ` changed since ${base === "HEAD" ? "the last commit" : base}`;
  const only = paths.filter(Boolean);
  if (changes.length === 0) {
    const under = only.length > 0 ? ` under ${only.join(", ")}` : "";
    print(`Nothing${under}${since && ` has${since}`}, so there is nothing to check.`);
    return NO_VERDICT;
  }
  const governing = contracts.filter((contract) => governed(contract, changes).length > 0);
  print(
    `${count(changes.length, "file")}${since}, ${count(governing.length, "contract")} ${governing.length === 1 ? "applies" : "apply"}`,
  );
  const ruleChanges = base === EVERYTHING ? [] : contractChanges(contracts, snapshot);
  for (const line of ruleChanges) print(line);
  const nobodyChecked = () => {
    print(
      `\nNo contract governs this change, so nobody checked it. You can land it. If you expected a contract here, "tenet rules" shows which files each one governs.${unread(snapshot.paths)}`,
    );
    return NO_VERDICT;
  };
  if (governing.length === 0 && ruleChanges.length === 0) return nobodyChecked();
  print();
  const report = await checkChange(run, changes, {
    stopAt: STOP_AFTER_MS,
    reply,
    onDone: ({ contract, broken, reused }) =>
      print(`${broken ? "✗" : "✓"} ${contract.id}${reused ? "  (nothing new to ask)" : ""}`),
  });
  const { open, closed, unfinished, heard, clashes, questions } = report;
  if (reply === undefined)
    for (const clash of clashes)
      print(
        `\nThese contracts get in each other's way: ${clash.contracts.join(", ")}\n${wrap(clash.problem)}\n   This does not hold up your change. Edit one of them, or tell whoever owns them.`,
      );
  if (governing.length === 0) return nobodyChecked();
  if (heard) printReply(heard, contracts);
  if (closed.length > 0) print();
  for (const { number, contract, note } of closed)
    print(`${number} (${contract}) is ${note ? `closed: ${note}` : "fixed"}`);
  printFindings(report, snapshot);
  const again = reply === undefined ? "run tenet again" : "give the same reply again";
  if (questions) {
    print(
      `\nThere is no model key (OPENROUTER_API_KEY). Left to answer: ${count(unfinished.length, "question")}.`,
    );
    print(`Give a fresh subagent this task: "Read ${questions} and do what it says."`);
    print(`Then ${again}.`);
  } else if (unfinished.length > 0) {
    printUnfinished(unfinished, again);
  }
  const [first] = open.flatMap(({ findings }) => findings).filter((finding) => !refusedTwice(finding));
  if (first) print(`\nFix it, or say why it is fine: tenet reply "${first.number} is fine because ..."`);
  print(
    `\n(${Math.round(performance.now() / 1000)} s${report.cost > 0 ? `, $${report.cost.toFixed(2)}` : ""})`,
  );
  print(`\n${["tenet", ...only].join(" ")}: ${summary(report, snapshot.tree)}`);
  for (const { number, contract, reason = "" } of report.accepted)
    print(wrap(`${number} (${contract}) accepted: "${reason}"`));
  if (open.length > 0 || questions) return NEEDS_YOU;
  return unfinished.length > 0 ? NO_VERDICT : KEPT;
}

/** Shows what one contract finds in changes that already landed. Whoever wrote it decides whether that is what they meant. */
async function evaluate(
  { snapshot, contracts, folder }: Omit<Run, "memory">,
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
  if (unfinished.length > 0) printUnfinished(unfinished, "run the same command again");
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
  print(`To continue, ${again}.`);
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
    const name = `${finding.number} (${finding.contract})`;
    const { stands, why, exception } = verdict;
    if (stands) {
      // A reason can be refused while a reviewer sees that the code was fixed as well.
      if (finding.state === "open") print(`\n${name} is still open. See "Refused" below.`);
      continue;
    }
    print(
      `\n${name} accepted, ${finding.checked ? "checked against the code" : "not verified"}\n${wrap(why)}`,
    );
    const path = contracts.find(({ id }) => id === finding.contract)?.path;
    if (exception)
      print(
        `   If this holds elsewhere too, add it under "## Exceptions" in ${path}:\n   - ${exception.replace(/^- */, "")}`,
      );
  }
  if (answer) print(`\n${wrap(answer, "")}`);
}

/** Everything that needs work, last on the page and short enough that no agent cuts it. */
function printFindings({ open, unfinished }: Report, snapshot: Snapshot) {
  let left = MAX_OUTPUT;
  const waiting = unfinished.map(({ name }) => name);
  for (const [at, item] of open.entries()) {
    const text = describe(item, waiting, snapshot);
    if (text.length > left && at > 0) {
      print(`\n${count(open.length - at, "more finding")}. Settle these first.`);
      return;
    }
    left -= text.length;
    print(`\n${text}`);
  }
}

function describe({ findings, problem, doneWhen }: Item, waiting: string[], snapshot: Snapshot): string {
  const heads = findings.map(({ number, contract, confirmed, path, quote }) => {
    const where = `${String(number).padEnd(2)} ${place({ path, quote }, snapshot)}`;
    const doubt = waiting.includes(contract) ? "not checked again yet" : !confirmed && "unconfirmed";
    return `${where}  ${contract}${doubt ? `  (${doubt})` : ""}\n   > ${firstLine(quote)}`;
  });
  const seen = findings.flatMap(({ evidence }) =>
    evidence ? [`See ${place(evidence, snapshot)}: ${firstLine(evidence.quote)}`] : [],
  );
  const refused = findings.flatMap(({ refused: past = [] }) =>
    past.map(({ reason, why }) => `Refused: "${reason}" ${why}`),
  );
  if (findings.some(refusedTwice))
    refused.push("Fix it now, or ask whoever owns the contract. Do not give a third reason.");
  const text = [problem, ...new Set(seen), `Done when: ${doneWhen}`, ...new Set(refused)];
  return [...heads, ...text.map((line) => wrap(line))].join("\n");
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
function summary({ governing, open, unfinished, accepted, numbers }: Report, tree: string): string {
  const found = open.flatMap(({ findings }) => findings);
  const broken = governing.filter(({ id }) => found.some(({ contract }) => contract === id));
  const kept = governing.filter(
    (one) => !broken.includes(one) && !unfinished.some(({ name }) => name === one.id),
  );
  const unchecked = accepted.filter(({ checked }) => !checked).length;
  const results = [
    `${kept.length} kept`,
    broken.length > 0 && `${broken.length} broken`,
    unfinished.length > 0 && `${unfinished.length} not finished`,
    accepted.length > 0 &&
      `${count(accepted.length, "reason")} accepted${unchecked ? ` (${unchecked} not verified)` : ""}`,
  ];
  const { added, removed, copied, perplexity, usual } = numbers;
  const counted = [
    `+${added} -${removed} lines`,
    `${copied} copied`,
    perplexity && usual && `perplexity ${perplexity.toFixed(1)} (usually ${usual.toFixed(1)})`,
  ];
  const join = (list: unknown[]) => list.filter(Boolean).join(", ");
  return `${join(results)} · ${join(counted)} · tree ${tree.slice(0, 7)}`;
}

/** Rules that this change adds, edits or removes. Whoever merges should see them. */
function contractChanges(contracts: Contract[], snapshot: Snapshot): string[] {
  return snapshot.changes.flatMap((change) => {
    const { path, from = path, status } = change;
    const before = contractBefore(change, snapshot);
    const now = contracts.find((contract) => contract.path === path);
    if (!before && !now)
      return status === "added" && isContractPath(path)
        ? [`${path} is not a contract yet. Begin it with three lines: "---", "applies: src/**" and "---".`]
        : [];
    // A file that moves out of its folder, or loses the lines that say what it governs, is no contract any more.
    const verb = !before ? "adds" : !now ? "removes" : from === path ? "edits" : "renames";
    return [`This change ${verb} the contract ${now ? path : from}${idle(now, snapshot.paths)}`];
  });
}

/** A pattern such as "src" looks right and matches no file, so nobody would ever be asked about its contract. */
const idle = (contract: Contract | undefined, paths: Set<string>): string =>
  contract && ![...paths].some(contract.governs)
    ? `, but its "applies" patterns match no file. Change them to match the files it is for`
    : "";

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
        : `${one.id}\n  ${one.title}\n  applies: ${one.applies.join(", ")}${idle(one, all)}`,
    );
  const none = paths.length > 0 ? "No contract governs that." : `There are no contracts. Try "tenet init".`;
  if (governing.length === 0) print(none + unread(all));
  return KEPT;
}

/** Tenet's own contracts, which are also the ones it gives away. */
export const STARTING = {
  "every-file-has-a-home": everyFileHasAHome,
  "one-way-to-do-each-job": oneWayToDoEachJob,
  "nothing-left-behind": nothingLeftBehind,
  "no-option-without-a-caller": noOptionWithoutACaller,
  "code-reads-as-expected": codeReadsAsExpected,
  "every-contract-can-be-broken": everyContractCanBeBroken,
};
const OWN_ROWS = /(?<=^\| --- \| --- \|\n)(?:\|.*\n)+/m;
const EXAMPLE_ROW = "| `src/example` | Replace this row with your own modules, one plain sentence each |\n";

async function init(cwd: string): Promise<number> {
  for (const [name, own] of Object.entries(STARTING)) {
    const file = Bun.file(join(cwd, ".contracts", `${name}.md`));
    const exists = await file.exists();
    if (!exists) await file.write(own.replace(OWN_ROWS, EXAMPLE_ROW));
    print(`${exists ? "kept " : "added"} .contracts/${name}.md`);
  }
  print(`
Next:
1. Fill in the table in .contracts/every-file-has-a-home.md, and delete any contract you do not want.
2. Write a rule of your own the same way: "applies" says which files it governs, the title is the rule, and "## Bad" shows code that breaks it. Then tenet eval <contract> tries it on changes that already landed.
3. Add this line to AGENTS.md: "Before you change code, run tenet rules <path>. Before you land it, run tenet. Fix what it finds, or say why it is fine with tenet reply."`);
  return KEPT;
}

const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? "" : "s"}`;
const isUnder = (path: string, under: string) =>
  under === "" || path === under || path.startsWith(`${under}/`);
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
