// What is remembered from one run to the next, in the .tenet folder.
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CannotRun, EVERYTHING } from "./git.ts";
import { digest } from "./question.ts";

import type { Answers } from "./reviewer.ts";

export type Quote = { path: string; quote: string };
export type Problem = Quote & { title?: string; problem: string; evidence?: Quote; doneWhen: string };

export type Finding = Problem & {
  issue?: number;
  proposal?: string;
  number: number;
  contract: string;
  state: "open" | "fixed" | "accepted" | "disproved";
  /** Whether the checker tried to disprove it and could not. */
  confirmed: boolean;
  /** The wording of the contract when this was found, as a hash. */
  rule: string;
  /** Why it is fine, once accepted, and whether a reviewer could check that. */
  reason?: string;
  checked?: boolean;
  refused?: { reason: string; why: string }[];
  /** Why it was closed, when nobody said it was fixed. */
  note?: string;
};

type Saved = { answer: Answers["review"] };
/** What the coordinator made of a set of open findings: which ones belong together, and which ones to settle first. */
export type Arranged = { key: string } & Answers["arrange"];
/** Contracts that get in each other's way, and the wording of all contracts that this was found for, as a hash. */
export type Compared = { wording: string; clashes: { contracts: string[]; problem: string }[] };
/** Answers to keep from earlier runs. A large review has several hundred questions. */
const KEPT_ANSWERS = 2_000;
const LONGEST_RUN_MS = 120_000;

export type Scope = { paths: string[]; base?: string; comparison?: string };

/** Replies read current files with the comparison and review method selected on this branch. */
export function branchReview(folder: string, branch: string) {
  const last = join(folder, "scope-" + digest(branch) + ".json");
  const handoff = !process.env.OPENROUTER_API_KEY;
  function resume(): Scope {
    const { paths, base, comparison, handoff: previous } = readJson(last);
    if (
      !Array.isArray(paths) ||
      !paths.every((path) => typeof path === "string") ||
      (base !== undefined && typeof base !== "string") ||
      typeof comparison !== "string" ||
      typeof previous !== "boolean"
    )
      throw new CannotRun("No valid review to reply to on this branch. Run tenet first.");
    if (previous !== handoff)
      throw new CannotRun(
        "OPENROUTER_API_KEY changed between set and unset. Restore its previous setting to reply, or repeat the original review command to use the new method.",
      );
    return { paths, comparison, ...(base !== undefined ? { base } : {}) };
  }
  function remember(scope: Scope, comparison: string) {
    writeJson(last, { ...scope, comparison, handoff });
  }
  function history({ base }: Scope) {
    // Keep existing branch history for ordinary reviews, separate from handoffs and alternate bases.
    const name =
      handoff || (base && base !== EVERYTHING)
        ? digest(branch, base, handoff)
        : branch + (base === EVERYTHING ? "@all" : "");
    return new Memory(folder, name);
  }
  return { resume, remember, history };
}

/** What is known about one branch. Everything public here is what its JSON file holds. */
export class Memory {
  readonly findings: Finding[] = [];
  /** What each reviewer said, under the key of what it was asked. */
  readonly answers: Record<string, Saved> = {};
  arranged: Arranged = { key: "", groups: [] };
  compared: Compared = { wording: "", clashes: [] };
  readonly talk: { author: string; coordinator: string }[] = [];
  readonly #file: string;

  constructor(folder: string, name: string) {
    this.#file = join(folder, `${name.replaceAll(/[^\p{L}\p{N}_.@-]+/gu, "_")}.json`);
    // A file that another version of Tenet wrote can lack some of these.
    Object.assign(this, readJson(this.#file));
    // Legacy answers omit the checker’s dependencies. Keep the findings and discard only that cache.
    for (const [key, saved] of Object.entries(this.answers)) if ("lookups" in saved) delete this.answers[key];
  }

  /** Numbers are what people type, so only a finding that needs them gets one. */
  add(finding: Omit<Finding, "number">) {
    const next = Math.max(0, ...this.findings.map(({ number }) => number)) + 1;
    this.findings.push({ number: finding.state === "open" ? next : 0, ...finding });
  }
  keep(key: string, saved: Saved) {
    delete this.answers[key];
    this.answers[key] = saved;
    for (const old of Object.keys(this.answers).slice(0, -KEPT_ANSWERS)) delete this.answers[old];
  }
  save() {
    writeJson(this.#file, this);
  }
}

/** Replaces the file in one step, so that nobody finds half of it. */
export function writeJson(file: string, content: object) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, JSON.stringify(content, null, 1));
  renameSync(`${file}.new`, file);
}

/** What one of the files in the .tenet folder holds, or nothing when there is no such file. */
export function readJson(file: string): Record<string, unknown> {
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch (error) {
    const { message } = error as Error;
    throw new CannotRun(`${file} is not valid JSON: ${message}. Correct it, or delete it to start again.`, {
      cause: error,
    });
  }
}

/** The folder for everything Tenet keeps. It ignores itself, so nobody has to edit .gitignore. */
export function tenetFolder(root: string): string {
  const folder = join(root, ".tenet");
  mkdirSync(folder, { recursive: true });
  if (!existsSync(join(folder, ".gitignore"))) writeFileSync(join(folder, ".gitignore"), "*\n");
  return folder;
}

/** Holds `file` until the end of the scope that says "using", or of this process. Waits for another holder. */
export function lock(file: string): Disposable {
  const database = new Database(file);
  database.run(`PRAGMA busy_timeout=${LONGEST_RUN_MS}; BEGIN EXCLUSIVE`);
  return database;
}
