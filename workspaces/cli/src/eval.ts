// Tries one contract on changes that already landed, so that whoever writes it sees what it catches and what else it says.
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { inTime, openQuestions } from "./check.ts";
import { type Contract, governed } from "./contracts.ts";
import { arrange, type Item } from "./coordinator.ts";
import { commitOf, history, type Snapshot } from "./git.ts";
import { type Measure, measureBeside } from "./measure.ts";
import { plan } from "./plan.ts";
import { type Finding, Memory, readJson, writeJson } from "./memory.ts";
import { digest } from "./question.ts";
import { reviewContract } from "./review.ts";
import { MODELS, openReviewers, type Provider, type Reviewers, type Unfinished } from "./reviewer.ts";
import { Trace } from "./trace.ts";

/** How often every contract reads the change that was named. Reviewers differ from run to run, so one answer says little. */
export const TIMES = 3;
/** Other changes, read once each, to see what the contract says where nobody knew of a problem. */
const OTHERS = 8;
/** Answers are kept so that trying other words asks only about those words. After this long they are deleted. */
const KEEP_MS = 24 * 60 * 60 * 1000;

const EXAMPLES = `You are given one rule about a codebase, and then examples in no particular order. Some break the rule and some keep it. Decide about each one by the rule's own words, as someone would who has never seen this codebase.

- An example is a piece of code, or of whatever else the rule is about. Words above it may say what is around it. Believe them.
- Examples often come from another codebase. That a name or a path is not in the rule's own list does not matter.
- What the rule leaves alone, for example under "Exceptions", does not break it.

Finish by calling "verdict", with one entry for every example.`;

/** An example that a reader who was not told what it is meant to show took for the opposite. */
export type Misread = { name: string; isBad: boolean; text: string; why: string };

/** The examples of a contract, and the rest of it. Under one heading, words that follow some code begin another example. */
function takeApart(text: string) {
  const sections = text.split(/^(?=## )/m);
  const examples = sections.flatMap((section) => {
    const [, kind, body = ""] = /^## (Bad|Good)\s*\n(.*)$/s.exec(section) ?? [];
    const each = kind ? body.trimEnd().split(/(?<=\n {4}.*\n\s*\n)(?=\S)/) : [];
    return each.map((example, at) => ({
      name: `Example ${at + 1} under "${kind}"`,
      isBad: kind === "Bad",
      text: example,
    }));
  });
  // The order says nothing about which ones are bad, and is the same every time.
  const mixed = examples.toSorted((a, b) => Bun.hash.crc32(a.text) - Bun.hash.crc32(b.text));
  return { rule: sections.filter((section) => !/^## (Bad|Good)\s/.test(section)).join(""), examples: mixed };
}

type Trial = {
  snapshot: Snapshot;
  folder: string;
  contract: Contract;
  /** What the contract said before this change, when that was something else. */
  old: Contract | undefined;
  others: Contract[];
};
/** What the contracts found in one change. The changes that landed are read by several at once, and more than once. */
type Read = { contract: Contract; time: number; finding: Finding };
/** The change named with --on. Each problem says in how many of the times it was found with the contract, and without it. */
export type Caught = {
  snapshot: Snapshot;
  caught: (Item & { now: number; before: number })[];
  /** Problems that only the other contracts found. */
  elsewhere: Item[];
};
type Seen = { commit: string; title: string; snapshot: Snapshot; findings: Finding[]; before: number };
type Tried = {
  misread?: Misread[] | undefined;
  named?: Caught | undefined;
  seen: Seen[];
  /** Changes without an answer, and why. What was found in them so far is left out. */
  unfinished: { name: string; why: string }[];
  cost: number;
};
type Options = { on: string | undefined; stopAt: number; provider?: Provider | undefined };

export async function tryOut(trial: Trial, { on, stopAt, provider }: Options): Promise<Tried> {
  const { snapshot, contract, old, others } = trial;
  const folder = join(trial.folder, "eval");
  /** Conversations that a run which was cut short left, and that the next one goes on with. */
  const running = join(folder, "running");
  mkdirSync(running, { recursive: true });
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".json")))
    if (Date.now() - statSync(join(folder, file)).mtimeMs > KEEP_MS) rmSync(join(folder, file));

  const named = on === undefined ? undefined : commitOf(snapshot, on);
  const mine = old ? [contract, old] : [contract];
  const recent = history(snapshot.frozen)
    .filter(({ tree, paths }) => tree !== named?.tree && paths.some(contract.governs))
    .slice(0, OTHERS);
  const contracts = [...mine, ...(named ? others : [])].map(({ id }) => ({ id }));
  const files = named?.changes.length ?? 0;
  const trace = new Trace(trial.folder, {
    branch: `eval of ${contract.id}`,
    tree: snapshot.tree,
    files,
    contracts,
  });
  const opened: Reviewers[] = [];

  /** Has contracts read a change that landed, `times` times. Nobody is shown what was found the other times. */
  async function read(change: Snapshot, by: Contract[], times: number): Promise<Read[] | Unfinished> {
    // Share one measurement across every reading. Cached answers need none.
    let counting: Promise<Measure> | undefined;
    const measure = () => (counting ??= measureBeside(change.frozen));
    const { reviews } = plan(change, by, []);
    const reads = Array.from({ length: times }, async (_, time) => {
      const file = join(running, `${digest(change.from, change.tree, time)}.sqlite`);
      const reviewers = await openReviewers(file, change, { trace, provider });
      opened.push(reviewers);
      const each = by.map(async (one) => {
        const own = reviews.get(one) ?? [];
        if (!own.length) return [];
        // Kept under what was asked, so that other words for one contract ask nothing again about the rest.
        const memory = new Memory(folder, digest(time, ...own.map(({ key }) => key)));
        const done = await reviewContract(own, { snapshot: change, measure, memory, reviewers });
        const open = memory.findings.filter(({ state }) => state === "open");
        return "unfinished" in done ? done : open.map((finding) => ({ contract: one, time, finding }));
      });
      return await Promise.all(each);
    });
    const all = (await Promise.all(reads)).flat();
    return all.find((one) => "unfinished" in one) ?? (all as Read[][]).flat();
  }

  async function readNamed(change: Snapshot): Promise<Caught | Unfinished> {
    const about = [...mine, ...others].filter((one) => governed(one, change.changes).length > 0);
    const reads = await read(change, about, TIMES);
    if ("unfinished" in reads) return reads;
    // One problem comes back in other words each time. The coordinator puts those together, as it does for several contracts.
    const found = new Map(reads.map(({ finding, ...by }, at) => [{ ...finding, number: at + 1 }, by]));
    const memory = new Memory(folder, "arranged");
    const desk = { snapshot: change, contracts: about, memory, reviewers: opened[0]! };
    const items = await arrange([...found.keys()], desk);
    if ("unfinished" in items) return items;
    memory.save();
    const times = ({ findings }: Item, without: Contract | undefined) => {
      const by = findings.map((finding) => found.get(finding)!).filter((one) => one.contract !== without);
      return new Set(by.map(({ time }) => time)).size;
    };
    const isMine = ({ findings }: Item) => findings.some((one) => mine.includes(found.get(one)!.contract));
    return {
      snapshot: change,
      caught: items
        .filter(isMine)
        .map((item) => ({ ...item, now: times(item, old), before: times(item, contract) })),
      elsewhere: items.filter((item) => !isMine(item)),
    };
  }

  async function readRecent({ commit, title }: (typeof recent)[number]): Promise<Seen | Unfinished> {
    const change = commitOf(snapshot, commit);
    const reads = await read(change, mine, 1);
    if ("unfinished" in reads) return reads;
    const findings = reads.filter((one) => one.contract === contract).map(({ finding }) => finding);
    return { commit, title, snapshot: change, findings, before: reads.length - findings.length };
  }

  /** Whether the words of the rule are enough to tell its bad examples from its good ones. */
  async function readExamples(): Promise<Misread[] | Unfinished> {
    const { rule, examples } = takeApart(contract.text);
    const file = join(folder, "examples-" + digest(EXAMPLES, MODELS, contract.text) + ".json");
    const cached = readJson(file);
    if (Array.isArray(cached.misread)) return cached.misread as Misread[];
    const reviewers = await openReviewers(join(running, "examples.sqlite"), snapshot, { trace, provider });
    opened.push(reviewers);
    const shown = examples.map(({ text }, at) => `# Example ${at + 1}\n\n${text}`);
    const reply = await reviewers.ask({
      role: "examples",
      instructions: EXAMPLES,
      question: [`# The rule\n\n${rule}`, ...shown].join("\n\n"),
      about: { contract: contract.id },
      check: ({ examples: said }) =>
        examples.some((_, at) => !said.some(({ number }) => number === at + 1))
          ? `Give an entry for every example, from 1 to ${examples.length}.`
          : undefined,
    });
    if ("unfinished" in reply) return reply;
    const misread = examples
      .map((one, at) => ({ ...one, ...reply.answer.examples.find(({ number }) => number === at + 1)! }))
      .filter(({ isBad, breaks }) => isBad !== breaks)
      .toSorted((a, b) => a.name.localeCompare(b.name));
    writeJson(file, { misread });
    return misread;
  }

  const tried: Pick<Tried, "misread" | "named"> = {};
  const seen: (Seen | undefined)[] = [];
  const { missing, need } = openQuestions();
  const reading: Promise<unknown>[] = [
    need("its examples", readExamples()).then((misread) => (tried.misread = misread)),
    ...recent.map((one, at) => need(one.commit, readRecent(one)).then((result) => (seen[at] = result))),
  ];
  if (named) reading.push(need(on!, readNamed(named)).then((caught) => (tried.named = caught)));
  await inTime(stopAt, Promise.all(reading));
  // What comes in while the reviewers are closed is too late to count. A change that was not finished leaves a hole.
  const finished = seen.filter((one) => one !== undefined);
  const unfinished = Array.from(missing, ([name, why]) => ({ name, why }));
  const result = { ...tried, seen: finished, unfinished };
  let cost = 0;
  for (const reviewers of opened) {
    cost += await reviewers.cost();
    await reviewers.close();
  }
  if (unfinished.length === 0) rmSync(running, { recursive: true });
  const found = [...(result.named?.caught ?? []), ...finished.flatMap(({ findings }) => findings)];
  trace.end({ contracts, open: found.length, unfinished: unfinished.length });
  return { ...result, cost };
}
