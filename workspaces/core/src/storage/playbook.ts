import type { Database } from "bun:sqlite";
import { rmSync } from "node:fs";
import { join, posix } from "node:path";
import { Effect } from "effect";
import type * as K from "../kernel/index.ts";
import type { Assessment, VerifiedRun } from "./advisory.ts";
import type { Publication } from "./runs.ts";
import { code, graduations } from "./graduation.ts";
import { ifCurrent, recent } from "./history.ts";
import { type GraduationProposal, Playbook, type PlaybookEntry } from "../evidence/index.ts";
import { decode, io, corrupt } from "./errors.ts";
import { directory, replaceFile } from "./files.ts";

const MAX_BYTES = 2_000;

type Observation = {
  item: Assessment;
  run: string;
  snapshot: K.Digest;
  baseSnapshot: K.Digest;
  paths: Set<string>;
  gap: string | null;
};

type Group = {
  runs: Set<string>;
  paths: Set<string>;
  evidence: Set<string>;
  kind: "recurring_violation" | "resolution_gap";
  clause: string;
  requirement: K.Digest;
  note: string;
};

function resolution(reason: string) {
  if (/unresolved import/iu.test(reason)) return "Unresolved import";
  const unresolved =
    /\bunresolved (?:module|reference|symbol|edge|path|dependency|target|package)s?\b/iu;
  const failure = /\b(?:resolution|cannot resolve|could not resolve|failed to resolve)\b/iu;
  if (unresolved.test(reason) || failure.test(reason)) return "Incomplete dependency resolution";
  return null;
}

function observations(runs: readonly VerifiedRun[], policy: K.Digest) {
  const subjects = new Map<string, Observation[]>();
  const requirements = new Map<string, K.Digest>();
  for (const run of runs) {
    const { inventory } = run;
    if (inventory.policy !== policy) break;
    for (const item of run.assessments) {
      requirements.getOrInsert(item.clause, item.requirement);
      const gap = resolution(item.detail?.reason ?? "");
      if (item.outcome === "excluded" || (item.outcome === "unverified" && !gap)) continue;
      // The sealed ID binds the clause, cell, subject and scope. A hold ends both streaks.
      const history = subjects.getOrInsertComputed(item.id, () => []);
      history.push({
        item,
        run: run.run,
        snapshot: inventory.snapshot,
        baseSnapshot: inventory.baseSnapshot,
        paths: new Set(
          item.detail?.paths.map((path) => posix.normalize(path.replaceAll("\\", "/"))),
        ),
        gap,
      });
    }
  }
  return { subjects, requirements };
}

function consistent(latest: Observation, older: Observation) {
  if (latest.item.requirement !== older.item.requirement) return false;
  if (!latest.item.detail || !older.item.detail) return false;
  if (latest.item.detail.dependencies === older.item.detail.dependencies) return true;
  // A sibling edit can change transitive reads. Count a fresh confirmation of the
  // identical semantic result, but cite only the proof from the current snapshot.
  return (
    latest.snapshot !== older.snapshot &&
    latest.item.detail.semantic &&
    latest.item.outcome === "violated" &&
    !latest.item.detail.reused &&
    !latest.item.detail.reason &&
    latest.item.detail.result === older.item.detail.result
  );
}

function streak(history: Observation[], latest: Observation, path: string, gap: string | null) {
  const repeated: Observation[] = [];
  for (const observation of history) {
    if (!consistent(latest, observation)) break;
    if (gap ? observation.gap !== gap : !observation.paths.has(path)) break;
    repeated.push(observation);
  }
  return repeated;
}

function record(
  groups: Map<string, Group>,
  history: Observation[],
  path: string,
  gap: string | null,
) {
  const latest = history[0];
  if (!latest) return;
  const repeated = streak(history, latest, path, gap);
  if (repeated.length < 2) return;
  const { clause, requirement } = latest.item;
  const note = gap ?? "Repeated violation";
  const key = JSON.stringify([clause, note]);
  const group = groups.getOrInsertComputed(key, () => ({
    kind: gap ? "resolution_gap" : "recurring_violation",
    clause,
    requirement,
    note,
    runs: new Set<string>(),
    paths: new Set<string>(),
    evidence: new Set<string>(),
  }));
  group.paths.add(path);
  for (const { run, item, snapshot, baseSnapshot } of repeated) {
    group.runs.add(run);
    if (snapshot === latest.snapshot && baseSnapshot === latest.baseSnapshot)
      group.evidence.add(item.detail?.evidence ?? run + "/" + item.id);
  }
}

function currentSnapshot(latest: Observation, current: VerifiedRun["inventory"]) {
  return latest.snapshot === current.snapshot && latest.baseSnapshot === current.baseSnapshot;
}

function aggregate(runs: readonly VerifiedRun[]): PlaybookEntry[] {
  const current = runs[0]?.inventory;
  if (!current) return [];
  const { snapshot, baseSnapshot, policy } = current;
  const { subjects, requirements } = observations(runs, policy);
  const groups = new Map<string, Group>();
  for (const history of subjects.values()) {
    const latest = history[0];
    if (!latest || !currentSnapshot(latest, current)) continue;
    if (latest.item.requirement !== requirements.get(latest.item.clause)) continue;
    const detail = latest.item.detail;
    if (!detail) continue;
    for (const path of latest.paths) record(groups, history, path, null);
    if (latest.gap) record(groups, history, detail.target, latest.gap);
  }
  return Array.from(groups.values(), ({ runs: ids, paths, evidence, ...entry }) => ({
    ...entry,
    snapshot,
    baseSnapshot,
    policy,
    occurrences: ids.size,
    paths: [...paths],
    evidence: [...evidence],
  }));
}

function median(values: number[]) {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const upper = values[middle] ?? 0;
  const lower = values[middle - 1] ?? upper;
  return values.length % 2 ? upper : lower + (upper - lower) / 2;
}

function timing(runs: readonly VerifiedRun[]): PlaybookEntry {
  const totals = runs.map(({ timing }) => timing.total_ms);
  const diagnostics = runs
    .map(({ timing }) => timing.first_diagnostic_ms)
    .filter((ms) => ms !== undefined);
  let note = "Median total_ms = " + median(totals);
  if (diagnostics.length >= 2) note += ", median first_diagnostic_ms = " + median(diagnostics);
  return {
    kind: "timing",
    clause: "timing",
    paths: [],
    occurrences: runs.length,
    requirement: null,
    evidence: runs.map(({ run }) => run),
    note,
  };
}

function rank(a: PlaybookEntry, b: PlaybookEntry) {
  if (a.occurrences !== b.occurrences) return b.occurrences - a.occurrences;
  if (a.clause !== b.clause) return a.clause < b.clause ? -1 : 1;
  if (a.note === b.note) return 0;
  return a.note < b.note ? -1 : 1;
}

function renderProposal(entry: GraduationProposal) {
  const sample = entry.evidence.slice(0, 3).map(code).join(", ");
  const label = entry.evidence.length > 3 ? "Evidence sample" : "Evidence";
  return (
    `\n## Graduation proposal (${entry.occurrences} confirmed occurrences)\n\n` +
    `${entry.proposal}\n\nRequirement ${code(entry.requirement)}\n\n${label} ${sample}\n`
  );
}

function render(entry: PlaybookEntry) {
  const lines = ["## " + code(entry.clause) + " (" + entry.occurrences + " runs)", entry.note];
  if (entry.requirement) lines.push("Requirement " + code(entry.requirement));
  if (entry.paths.length) lines.push("Paths " + entry.paths.map(code).join(", "));
  lines.push("Evidence " + entry.evidence.map(code).join(", "));
  return "\n" + lines.join("\n\n") + "\n";
}

function fit(text: string, entry: PlaybookEntry) {
  const full = text + render(entry);
  if (Buffer.byteLength(full, "utf8") <= MAX_BYTES) return { entry, text: full };
  if (entry.kind === "timing" || (entry.paths.length <= 1 && entry.evidence.length <= 1))
    return null;

  // Keep a path and its corresponding proof together from the newest observation.
  const sample = {
    ...entry,
    note: entry.note + " (showing one example)",
    paths: entry.paths.slice(0, 1),
    evidence: entry.evidence.slice(0, 1),
  };
  const shortened = text + render(sample);
  return Buffer.byteLength(shortened, "utf8") <= MAX_BYTES
    ? { entry: sample, text: shortened }
    : null;
}

const summarize = Effect.fnUntraced(function* (runs: readonly VerifiedRun[]) {
  const candidates = aggregate(runs);
  if (runs.length >= 2) candidates.push(timing(runs));
  const entries: PlaybookEntry[] = [];
  let text =
    "# Generated advisory summary (non-authoritative)\n\nRegenerated from verified runs. Deleting `.tenet/` removes it cleanly.\n";
  const proposals: GraduationProposal[] = [];
  for (const proposal of yield* graduations(runs)) {
    const next = text + renderProposal(proposal);
    if (Buffer.byteLength(next, "utf8") > MAX_BYTES) continue;
    text = next;
    proposals.push(proposal);
  }
  for (const entry of candidates.sort(rank)) {
    const next = fit(text, entry);
    if (!next) continue;
    text = next.text;
    entries.push(next.entry);
  }
  if (!entries.length && !proposals.length) text = "";
  const generatedFromRuns = runs.map(({ run }) => run);
  const book: Playbook = {
    generatedFromRuns,
    entries,
    graduations: proposals,
    tokens: Buffer.byteLength(text, "utf8"),
  };
  return { book: yield* decode(Playbook, book), text };
});

const replace = Effect.fnUntraced(function* (base: string, text: string) {
  if (!(yield* directory(base))) return yield* corrupt("Invalid storage directory");
  const path = join(base, "playbook.md");
  if (!text) return yield* io(() => rmSync(path, { force: true }));
  yield* replaceFile(path, text);
});

export const readPlaybook = Effect.fn("tenet.storage.readPlaybook")(function* (
  db: Database | null,
  base: string,
) {
  const { runs } = yield* recent(db, base);
  return (yield* summarize(runs)).book;
});

export const regenerate = Effect.fn("tenet.storage.regenerate")(function* (
  db: Database,
  base: string,
  published?: Publication,
) {
  const { rows, runs, updates } = yield* recent(db, base, published);
  const { text } = yield* summarize(runs);
  yield* ifCurrent(db, rows, updates, replace(base, text));
});
