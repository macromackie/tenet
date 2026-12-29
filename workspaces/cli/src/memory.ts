// What is remembered from one run to the next, in the .tenet folder.
import { Database } from "bun:sqlite";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { CannotRun, EVERYTHING, type Snapshot } from "./git.ts";
import { digest } from "./question.ts";

import type { Answers } from "./reviewer.ts";

export type Quote = { path: string; quote: string };
export type Problem = Quote & { title?: string; problem: string; evidence?: Quote; doneWhen: string };

export type Finding = Problem & {
  issue?: number;
  /** Which assignment last settled this finding. */
  review?: string;
  number: number;
  contract: string;
  state: "open" | "fixed" | "accepted" | "disproved";
  /** The wording of the contract when this was found, as a hash. */
  rule: string;
  /** Why it is fine, once accepted, and whether a reviewer could check that. */
  reason?: string;
  checked?: boolean;
  replies?: { reason: string; why: string; narrowed?: boolean }[];
  /** Why it was closed, when nobody said it was fixed. */
  note?: string;
  /** A past exception can explain a fix. It cannot authorize a recurrence. */
  resolution?: string;
};

/** A completed review records every active finding, including ones excused without a new claim. */
type Saved = { answer: Answers["review"]; settled?: number[]; fixes?: string; pending?: string };
/** What the coordinator made of a set of open findings: which ones belong together, and which ones to settle first. */
export type Arranged = { key: string } & Answers["arrange"];
/** Contracts that get in each other's way, and the wording of all contracts that this was found for, as a hash. */
export type Compared = { wording: string; clashes: { contracts: string[]; problem: string }[] };
/** Answers to keep from earlier runs. A large review has several hundred questions. */
const KEPT_ANSWERS = 2_000;
const LONGEST_RUN_MS = 120_000;

const scopeKey = (from: string, paths: string[]) => digest(from, paths);

function versions(changes: Snapshot["changes"]): [string, string][] {
  return changes.map(({ path, version, from }) => [path, from ? version + " " + from : version]);
}

export type Scope = { paths: string[]; base?: string; comparison?: string };

const historyFile = (folder: string, name: string) =>
  join(folder, `${name.replaceAll(/[^\p{L}\p{N}_.@-]+/gu, "_")}.json`);

/** Replies read current files with the comparison selected on this branch. */
export function branchReview(folder: string, branch: string) {
  // Older filenames conflated e.g. fix/ui and fix_ui. Never guess who owned their replies.
  const directory = join(folder, "history");
  const scopeFile = "scope-" + digest(branch) + ".json";
  const last = join(directory, scopeFile);
  function previous(base?: string) {
    if (base && base !== EVERYTHING) return { file: historyFile(folder, digest(branch, base, false)) };
    // An underscore could stand for a slash, @all for a mode and a digest for a comparison.
    const file = historyFile(folder, base === EVERYTHING ? branch + "@all" : branch);
    const ambiguous = /_|@all$|^(scope-)?[a-f0-9]{24}$/i.test(basename(file, ".json"));
    if (!ambiguous) return { file };
    const { findings } = readJson(file);
    const open = Array.isArray(findings) && findings.some((f: Finding) => f?.state === "open");
    const warning = open
      ? `Check .tenet/${basename(file)} for open issues. Tenet can't tell which branch or comparison they belong to. Archive the file once you've accounted for them.`
      : undefined;
    return { warning };
  }
  function resume(): Scope {
    const legacy = !existsSync(last);
    const { paths, base, comparison, handoff } = readJson(legacy ? join(folder, scopeFile) : last);
    if (
      !Array.isArray(paths) ||
      !paths.every((path) => typeof path === "string") ||
      (base !== undefined && typeof base !== "string") ||
      typeof comparison !== "string" ||
      handoff === true
    )
      throw new CannotRun("No valid review to reply to on this branch. Run tenet first.");
    if (legacy) {
      const prior = previous(base);
      if (!prior.file)
        throw new CannotRun([prior.warning, "Run tenet before replying."].filter(Boolean).join("\n"));
    }
    return { paths, comparison, ...(base !== undefined ? { base } : {}) };
  }
  function remember(scope: Scope, comparison: string) {
    writeJson(last, { ...scope, comparison });
  }
  function history({ base }: Scope) {
    const key = digest(branch, base);
    const { file, warning } = previous(base);
    const prior = existsSync(historyFile(directory, key)) ? undefined : file;
    return {
      memory: new Memory(directory, key, prior),
      warning,
    };
  }
  return { resume, remember, history };
}

/** What is known about one branch. Everything public here is what its JSON file holds. */
export class Memory {
  last?: { scope: string; tree?: string; files: [string, string][] };
  readonly findings: Finding[] = [];
  /** What each reviewer said, under the key of what it was asked. */
  readonly answers: Record<string, Saved> = {};
  arranged: Arranged = { key: "", groups: [] };
  compared: Compared = { wording: "", clashes: [] };
  readonly talk: { author: string; coordinator: string }[] = [];
  readonly #file: string;

  constructor(folder: string, name: string, previous?: string) {
    this.#file = historyFile(folder, name);
    // A file that another version of Tenet wrote can lack some of these.
    Object.assign(this, readJson(previous ?? this.#file));
    for (const finding of this.findings) {
      if ("proposal" in finding) delete finding.proposal;
      if ("confirmed" in finding) delete finding.confirmed;
      const legacy = finding as Finding & { refused?: Finding["replies"] };
      if (legacy.refused) {
        (finding.replies ??= []).push(...legacy.refused);
        delete legacy.refused;
      }
    }
    // Legacy answers omit the checker’s dependencies. Keep the findings and discard only that cache.
    for (const [key, saved] of Object.entries(this.answers)) if ("lookups" in saved) delete this.answers[key];
  }

  /** Numbers are what people type, so only a finding that needs them gets one. */
  add(finding: Omit<Finding, "number">) {
    const next = Math.max(0, ...this.findings.map(({ number }) => number)) + 1;
    const saved = { number: finding.state === "open" ? next : 0, ...finding };
    this.findings.push(saved);
    return saved;
  }

  /** The temporary Git tree may be gone by the next review. Keep file identities, never a second copy of the code. */
  remember({ from, tree, changes }: Snapshot, paths: string[]) {
    this.last = {
      scope: scopeKey(from, paths),
      tree,
      files: versions(changes),
    };
  }

  since(snapshot: Snapshot, paths: string[]): string {
    const { from, changes } = snapshot;
    if (this.last?.scope !== scopeKey(from, paths)) return "";
    const previous = new Map(this.last.files);
    const edits: string[] = [];
    for (const [path, version] of versions(changes)) {
      if (previous.get(path) !== version) edits.push(path);
      previous.delete(path);
    }
    for (const path of previous.keys()) edits.push(`${path} (left the diff)`);
    if (edits.length && this.last.tree) {
      const patch = snapshot.editsSince(this.last.tree, paths);
      if (patch) edits.push("\nLatest patch (removed text omitted):\n" + patch);
    }
    return edits.join("\n");
  }

  // A later fix may have landed in a file absent from the earlier tree. Known claims get a direct recheck.
  fixes(contract: string, known: number[]) {
    return digest(
      this.findings.filter(
        (one) => one.contract === contract && one.state === "fixed" && !known.includes(one.number),
      ),
    );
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

export function writeJson(file: string, content: object) {
  writeText(file, JSON.stringify(content, null, 1));
}

/** Replaces the file in one step, so that nobody finds half of it. */
export function writeText(file: string, text: string) {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.new`;
  writeFileSync(temporary, text, { mode: 0o600 });
  renameSync(temporary, file);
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
