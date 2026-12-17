import { isUtf8 } from "node:buffer";
import { Effect, Schema as S } from "effect";
import {
  aliasChanges,
  captureHistory,
  captureSeed,
  type ChangeWindow,
  type HistoryChange,
  type Snapshot,
} from "../snapshot/index.ts";
import { readGeneratedPatterns, roleAssignment } from "../graph/index.ts";
import { explicitRoles, Config } from "./config.ts";
import type { Project } from "./project.ts";
import { source as readText } from "./source.ts";
import { source } from "./targets.ts";
import { Relative, Text } from "./validate.ts";

const ratio = S.NullOr(S.Finite);
const Churn = S.Struct({
  start: S.Natural,
  end: S.Natural,
  net: S.Int,
  added: S.Natural,
  deleted: S.Natural,
  transfersIn: S.optionalKey(S.Natural),
  transfersOut: S.optionalKey(S.Natural),
  growth: ratio,
});
const Trend = S.Struct({
  commits: S.Natural,
  production: Churn,
  test: Churn,
  fixture: Churn,
  snapshot: Churn,
  story: Churn,
  gaps: S.Array(S.String),
  filesAdded: S.Natural,
  filesRemoved: S.Natural,
  deletionRate: ratio,
  consolidationRatio: ratio,
  growthLead: ratio,
  reconciliationComplete: S.optionalKey(S.Boolean),
});
const suiteLines = S.Struct({
  added: S.Natural,
  deleted: S.Natural,
  transfersIn: S.Natural,
  transfersOut: S.Natural,
}).annotate({ identifier: "SuiteLines" });
export const SuiteContributor = S.Struct({
  suite: Text,
  owner: S.NullOr(Text),
  paths: S.Array(Relative).check(S.isMaxLength(3), S.isUnique()),
  filesAdded: S.Natural,
  filesRemoved: S.Natural,
  filesRenamed: S.Natural,
  test: suiteLines,
  fixture: suiteLines,
  snapshot: suiteLines,
});
export type SuiteContributor = typeof SuiteContributor.Type;
export const TestTrends = S.Struct({
  drilldown: S.optionalKey(
    S.Struct({
      window: S.Literals(["current", "recent", "trailing"]),
      suites: S.Array(SuiteContributor).check(S.isMaxLength(3)),
    }),
  ),
  current: S.NullOr(Trend),
  recent: S.NullOr(Trend),
  trailing: S.NullOr(Trend),
  partial: S.Boolean,
  captureComplete: S.optionalKey(S.Boolean),
  classificationComplete: S.optionalKey(S.Boolean),
  reconciliationComplete: S.optionalKey(S.Boolean),
  gaps: S.Array(S.String),
  warning: S.NullOr(S.String),
});
export type TestTrends = typeof TestTrends.Type;

export type Group = "production" | "test" | "fixture" | "snapshot" | "story";
type File = { group: Group | null; lines: number };
export type Endpoint = ReadonlyMap<string, File>;
export type Transition = HistoryChange & { before?: File | null; after?: File | null };

function category(path: string, role: string): Group | undefined {
  if (role === "generated") return;
  if (/(?:^|\/)(?:__snapshots__|goldens?)\/|\.(?:snap|golden)$/u.test(path)) return "snapshot";
  if (/(?:^|\/)(?:fixtures|__fixtures__)\//u.test(path)) return "fixture";
  if (role === "story" || /\.stories\./u.test(path)) return "story";
  if (!source.test(path)) return;
  if (role === "test" || role === "production") return role;
  return;
}

const historicalRoles = S.decodeUnknownEffect(S.Struct({ roles: Config.fields.roles }));
const readRoles = Effect.fnUntraced(function* (view: Snapshot) {
  if (!view.file("tenet.toml")) return explicitRoles();
  const text = yield* readText(view, "tenet.toml");
  const data = yield* Effect.try((): unknown => Bun.TOML.parse(text));
  return explicitRoles((yield* historicalRoles(data)).roles);
});

const settings = Effect.fnUntraced(function* (view: Snapshot) {
  const roles = yield* readRoles(view);
  const patterns = [
    "**/generated/**",
    "**/__generated__/**",
    ...(yield* readGeneratedPatterns(view)),
  ];
  return { roles, patterns };
});
type Settings = Effect.Success<ReturnType<typeof settings>>;

function classify(
  path: string,
  bytes: Uint8Array,
  { roles, patterns }: Settings,
  gaps: Set<string>,
) {
  const assigned = roles(path);
  if (assigned.length > 1) gaps.add("Ambiguous role for " + path);
  const text = new TextDecoder().decode(bytes);
  const role = roleAssignment(path, text, patterns, assigned[0]).role;
  const group = category(path, role);

  if (text.includes("\0") || !isUtf8(bytes)) {
    if (group) gaps.add("Binary or unreadable source " + path);
    return;
  }
  const lines = text ? text.split("\n").length - Number(text.endsWith("\n")) : 0;
  return { group: group ?? null, lines };
}

export const endpoint = Effect.fnUntraced(function* (view: Snapshot, gaps: Set<string>) {
  const files = new Map<string, File>();
  const policy = yield* settings(view).pipe(
    Effect.catch(() => {
      gaps.add("Historical role settings could not be classified");
      return Effect.succeed({
        roles: explicitRoles(),
        patterns: ["**/generated/**", "**/__generated__/**"],
      });
    }),
  );
  for (const path of view.glob("**/*")) {
    const entry = view.file(path);
    if (!entry || entry.mode === "symlink" || !category(path, "production")) continue;
    const file = classify(path, yield* view.bytes(entry.hash), policy, gaps);
    if (file) files.set(path, file);
  }
  return { files, policy, affectsAlias: aliasChanges(view) };
});

export function transitions(
  start: Endpoint,
  end: Endpoint,
  changes: readonly HistoryChange[],
  reclassify: boolean,
) {
  const touched = new Set<string>();
  const result: Transition[] = [];
  for (const c of changes) {
    const path = c.from ?? c.path;
    touched.add(path).add(c.path);
    const before = start.get(path) ?? null;
    const after = end.get(c.path) ?? null;
    if (before?.group || after?.group) result.push({ ...c, before, after });
  }
  if (reclassify) transferUntouched(start, end, touched, result);
  return result;
}

function transferUntouched(
  start: Endpoint,
  end: Endpoint,
  touched: Set<string>,
  result: Transition[],
) {
  // A role declaration or generated glob can transfer an untouched file.
  for (const path of new Set([...start.keys(), ...end.keys()])) {
    if (touched.has(path)) continue;
    const before = start.get(path) ?? null;
    const after = end.get(path) ?? null;
    if (before?.group !== after?.group) result.push({ path, before, after, added: 0, deleted: 0 });
  }
}

type Commit = ChangeWindow["commits"][number];
function policyChanged(commit: Commit) {
  const policy = (path: string) => path === "tenet.toml" || /(^|\/)\.gitattributes$/u.test(path);
  if (commit.entries?.some((e) => e.symlink)) return true;
  return commit.changes.some((c) => policy(c.path) || (c.from && policy(c.from)));
}
function advance(
  state: Effect.Success<ReturnType<typeof endpoint>>,
  commit: Commit,
  blobs: ReadonlyMap<string, Uint8Array>,
  gaps: Set<string>,
  cache: Map<string, File | undefined>,
) {
  const files = new Map(state.files);
  for (const c of commit.changes) files.delete(c.from ?? c.path);
  if (!commit.entries) gaps.add("Missing transition metadata for " + commit.oid);
  for (const { path, oid } of commit.entries ?? []) {
    if (!oid || !category(path, "production")) continue;
    const bytes = blobs.get(oid);
    if (!bytes) {
      gaps.add("Missing historical blob for " + path);
      continue;
    }
    const item = cache.getOrInsertComputed(oid + path, () =>
      classify(path, bytes, state.policy, gaps),
    );
    if (item) files.set(path, item);
  }
  return { ...state, files };
}
function changedBlobs(commits: Commit[], head: string | null) {
  const ids = new Set<string>();
  for (const [index, c] of commits.entries()) {
    if (checkpointAt(c, head, commits.length - index)) continue;
    for (const { path, oid } of c.entries ?? [])
      if (oid && category(path, "production")) ids.add(oid);
  }
  return ids;
}
function checkpointAt(commit: Commit, head: string | null, remaining: number, alias = false) {
  return commit.oid === head || remaining === 21 || policyChanged(commit) || alias;
}
function loader(
  { revision }: Project,
  history: ChangeWindow,
  base: Effect.Success<ReturnType<typeof endpoint>>,
  gaps: Set<string>,
) {
  return Effect.fnUntraced(function* (oid: string) {
    if (oid === revision.baseSha) return base;
    const view = yield* captureSeed(revision.root, oid, history.head);
    if (view) return yield* endpoint(view, gaps);
    return;
  });
}
function connected(history: ChangeWindow, head: string | null) {
  if (!head || history.head !== head || !history.commits.length) return false;
  let expected: string | null = head;
  for (const commit of history.commits) {
    if (commit.oid !== expected) return false;
    expected = commit.parent;
  }
  return true;
}

export const historical = Effect.fnUntraced(function* (
  project: Project,
  history: ChangeWindow,
  base: Effect.Success<ReturnType<typeof endpoint>>,
  gaps: Set<string>,
) {
  if (!connected(history, project.revision.headSha)) return;
  const commits = history.commits
    .slice(0, 100)
    .filter((c) => c.parent !== null)
    .reverse();
  const first = commits[0]?.parent;
  if (!first) return;
  const { revision } = project;
  const load = loader(project, history, base, gaps);
  const initial = yield* load(first);
  if (!initial) return;
  let state = initial;
  const start = state.files;
  let recent = start;
  const steps: Transition[][] = [];
  const ids = changedBlobs(commits, history.head);
  const blobs = yield* captureHistory.blobs(revision.root, ids);
  const cache = new Map<string, File | undefined>();
  for (const [index, commit] of commits.entries()) {
    const alias = commit.changes.some(state.affectsAlias);
    const checkpoint = checkpointAt(commit, history.head, commits.length - index, alias);
    const next: typeof initial | undefined = checkpoint
      ? yield* load(commit.oid)
      : advance(state, commit, blobs, gaps, cache);
    if (!next) return;
    if (checkpoint) cache.clear();
    steps.push(transitions(state.files, next.files, commit.changes, checkpoint));
    state = next;
    if (index === commits.length - 21) recent = next.files;
  }
  return { start, recent, end: state.files, steps };
});

export function inconsistent(c: Transition) {
  if (c.added === null || c.deleted === null) return true;
  if (c.before && c.deleted > c.before.lines) return true;
  if (c.after && c.added > c.after.lines) return true;
  return c.before && c.after && c.before.lines - c.deleted !== c.after.lines - c.added;
}
