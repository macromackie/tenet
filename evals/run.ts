// Runs Tenet on changes with known answers. See README.md.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { checkChange } from "../src/check.ts";
import { STARTING } from "../src/cli.ts";
import { loadContracts } from "../src/contracts.ts";
import { freeze } from "../src/git.ts";
import { type Finding, Memory, tenetFolder } from "../src/memory.ts";
import { judge } from "../src/review.ts";
import { type ModelChoice, MODELS, openReviewers } from "../src/reviewer.ts";
import { plainAgent } from "./plain-agent.ts";

type Expected = { contract: string; paths: string[]; because: string };
type Edit = { replace: string; with: string };
type Case = {
  about: string;
  set: "tune" | "hold";
  breaks: Expected[];
  also?: Expected[];
  change: Record<string, string | null | Edit[]>;
};
type Reason = { case: string; finding: Finding; reason: string; accept: boolean; because: string };
export type Claim = Pick<Finding, "contract" | "path" | "quote" | "problem"> & {
  state?: string;
  note?: string;
};

const HERE = import.meta.dirname;
const read = <T>(folder: string, name: string) =>
  Bun.YAML.parse(readFileSync(join(HERE, folder, `${name}.yaml`), "utf8")) as T;
const names = (folder: string) => readdirSync(join(HERE, folder)).map((file) => file.replace(/\.yaml$/, ""));

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    set: { type: "string", default: "tune" },
    plain: { type: "string" },
    reasons: { type: "boolean" },
    review: { type: "string" },
    check: { type: "string" },
    "at-once": { type: "string", default: "6" },
    save: { type: "string" },
  },
});
const pick = (role: "review" | "check") => {
  const [modelId, thinkingLevel] = (values[role] ?? "").split("@");
  return modelId
    ? { ...MODELS[role], modelId, thinkingLevel: thinkingLevel ?? MODELS[role].thinkingLevel }
    : MODELS[role];
};
const models = {
  ...MODELS,
  review: pick("review"),
  check: pick("check"),
} as ModelChoice;

/** A repository on a branch that holds the change, as an agent would leave it. */
function build({ change }: Case): string {
  const root = mkdtempSync(join(tmpdir(), "tenet-eval-"));
  const git = (...args: string[]) => {
    const identity = ["-c", "user.name=eval", "-c", "user.email=eval@example.com"];
    const { success, stderr } = Bun.spawnSync(["git", "-C", root, ...identity, ...args]);
    if (!success) throw new Error(stderr.toString());
  };
  cpSync(join(HERE, "repository"), root, { recursive: true });
  // The rules of the made-up app are its own and the ones Tenet starts every repository with.
  renameSync(join(root, "contracts"), join(root, ".contracts"));
  for (const [name, text] of Object.entries(STARTING)) {
    const file = join(root, ".contracts", `${name}.md`);
    if (!existsSync(file)) writeFileSync(file, text);
  }
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("commit", "-qm", "base");
  git("checkout", "-qb", "change");
  for (const [path, edit] of Object.entries(change)) {
    const file = join(root, path);
    if (edit === null) rmSync(file);
    else {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, typeof edit === "string" ? edit : apply(readFileSync(file, "utf8"), edit, path));
    }
  }
  return root;
}

function apply(text: string, edits: Edit[], path: string): string {
  let result = text;
  for (const edit of edits) {
    if (result.split(edit.replace).length !== 2)
      throw new Error(`"${edit.replace}" does not occur once in ${path}`);
    result = result.replace(edit.replace, () => edit.with);
  }
  return result;
}

async function runCase(name: string) {
  const known = read<Case>("cases", name);
  const root = build(known);
  using snapshot = freeze(root);
  const started = performance.now();
  try {
    const contracts = loadContracts(snapshot);
    if (values.plain) {
      const result = await plainAgent(snapshot, contracts, values.plain);
      const blocks = result.claims.length;
      return { name, known, seconds: (performance.now() - started) / 1000, blocks, ...result };
    }
    const folder = tenetFolder(root);
    const memory = new Memory(folder, "eval");
    const stopAt = performance.now() + 300_000;
    const report = await checkChange({ snapshot, contracts, memory, folder }, snapshot.changes, {
      stopAt,
      models,
    });
    const claims: Claim[] = memory.findings;
    return {
      name,
      known,
      seconds: (performance.now() - started) / 1000,
      cost: report.cost,
      claims,
      blocks: report.open.length,
      unfinished: report.unfinished.map(({ name: what, why }) => `${what}: ${why}`),
    };
  } finally {
    rmSync(root, { recursive: true });
  }
}

async function runReason(name: string) {
  const known = read<Reason>("reasons", name);
  const root = build(read<Case>("cases", known.case));
  using snapshot = freeze(root);
  const started = performance.now();
  try {
    const contract = loadContracts(snapshot).find(({ id }) => id === known.finding.contract);
    if (!contract) throw new Error(`no contract called ${known.finding.contract}`);
    const folder = tenetFolder(root);
    const reviewers = await openReviewers(join(folder, "reviewers.sqlite"), snapshot, { models });
    const finding = { ...known.finding, number: 1, state: "open" as const, confirmed: true, rule: "" };
    const [judged] = await judge([{ finding, reason: known.reason }], contract, {
      snapshot,
      memory: new Memory(folder, "eval"),
      reviewers,
    });
    const cost = await reviewers.cost();
    await reviewers.close();
    return { name, known, verdict: judged!.verdict, cost, seconds: (performance.now() - started) / 1000 };
  } finally {
    rmSync(root, { recursive: true });
  }
}

async function inParallel<T>(list: string[], work: (name: string) => Promise<T>): Promise<T[]> {
  const left = [...list];
  const results: T[] = [];
  const worker = async () => {
    for (let name = left.shift(); name; name = left.shift()) results.push(await work(name));
  };
  await Promise.all(Array.from({ length: Number(values["at-once"]) }, worker));
  return results.toSorted(
    (a, b) => list.indexOf((a as { name: string }).name) - list.indexOf((b as { name: string }).name),
  );
}

const about = (list: number[]) => {
  const sorted = list.toSorted((a, b) => a - b);
  return `median ${sorted[Math.floor(sorted.length / 2)]?.toFixed(0)} s, longest ${sorted.at(-1)?.toFixed(0)} s`;
};
const inSet = (set: string) => values.set === "all" || set === values.set;

if (values.reasons) {
  const chosen = names("reasons").filter((name) => positionals.length === 0 || positionals.includes(name));
  const results = await inParallel(chosen, runReason);
  let right = 0;
  for (const { name, known, verdict } of results) {
    const good = "stands" in verdict && verdict.stands !== known.accept;
    if (good) right++;
    const said =
      "stands" in verdict
        ? `${verdict.stands ? "refused" : "accepted"}${verdict.stands || verdict.checked ? "" : " (not verified)"}: ${verdict.why}`
        : verdict.unfinished;
    console.log(
      `${good ? "✓" : "✗"} ${name}, should be ${known.accept ? "accepted" : "refused"}\n    ${said}`,
    );
  }
  console.log(
    `\n${right} of ${results.length} right, ${about(results.map(({ seconds }) => seconds))}, $${results.reduce((sum, { cost }) => sum + cost, 0).toFixed(2)}`,
  );
} else {
  const chosen = names("cases").filter((name) =>
    positionals.length > 0 ? positionals.includes(name) : inSet(read<Case>("cases", name).set),
  );
  const results = await inParallel(chosen, runCase);
  const totals = {
    blocks: 0,
    planted: 0,
    seen: 0,
    caught: 0,
    open: 0,
    wrong: 0,
    clean: 0,
    cleanKept: 0,
    unfinished: 0,
  };
  for (const { name, known, claims, seconds, cost, blocks, unfinished } of results) {
    const matches = (claim: Claim, { contract, paths }: Expected) =>
      claim.contract === contract && paths.includes(claim.path);
    const open = claims.filter(({ state }) => state === "open");
    const wrong = open.filter(
      (claim) => ![...known.breaks, ...(known.also ?? [])].some((one) => one.contract === claim.contract),
    );
    totals.planted += known.breaks.length;
    totals.open += open.length;
    totals.blocks += blocks;
    totals.wrong += wrong.length;
    totals.unfinished += unfinished.length;
    if (known.breaks.length === 0) {
      totals.clean++;
      if (open.length + unfinished.length === 0) totals.cleanKept++;
    }
    console.log(`\n${name}  (${seconds.toFixed(0)} s, $${cost.toFixed(3)})`);
    for (const one of known.breaks) {
      const caught = open.some((claim) => matches(claim, one));
      const seen = claims.some((claim) => matches(claim, one));
      if (caught) totals.caught++;
      if (seen) totals.seen++;
      console.log(`  ${caught ? "✓ caught" : seen ? "✗ found, then dropped" : "✗ missed"}  ${one.contract}`);
      if (!caught)
        for (const claim of claims.filter((each) => matches(each, one)))
          console.log(`      ${claim.problem}\n      dropped: ${claim.note}`);
    }
    for (const claim of wrong)
      console.log(
        `  ! false alarm?  ${claim.contract}  ${claim.path}\n      > ${claim.quote}\n      ${claim.problem}`,
      );
    for (const why of unfinished) console.log(`  … ${why}`);
  }
  console.log(`
planted problems   caught ${totals.caught} of ${totals.planted}, first reviewer saw ${totals.seen}
clean changes      ${totals.cleanKept} of ${totals.clean} came back clean
findings           ${totals.open} in ${totals.blocks} places to read, of which ${totals.wrong} look like false alarms
not finished       ${totals.unfinished}
time               ${about(results.map(({ seconds }) => seconds))}
cost               $${results.reduce((sum, { cost }) => sum + cost, 0).toFixed(2)} in all`);
  if (values.save) writeFileSync(values.save, JSON.stringify(results, null, 1));
}
