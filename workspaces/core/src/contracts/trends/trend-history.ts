import { Effect } from "effect";
import * as git from "../../snapshot/index.ts";
import {
  category,
  type Classifier,
  type Endpoint,
  type State,
  type File,
} from "./classify-files.ts";
import type { Project } from "../policy/project-view.ts";

export type Transition = git.HistoryChange & { before?: File | null; after?: File | null };

export function transitions(
  start: Endpoint,
  end: Endpoint,
  changes: readonly git.HistoryChange[],
  reclassify: boolean,
) {
  const touched = new Set<string>();
  const result: Transition[] = [];
  for (const change of changes) {
    const path = change.from ?? change.path;
    touched.add(path).add(change.path);
    const before = start.get(path) ?? null;
    const after = end.get(change.path) ?? null;
    if (before?.group || after?.group) result.push({ ...change, before, after });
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

const count = Effect.fnUntraced(function* (project: Project, change: git.Change) {
  let added = 0;
  let deleted = 0;
  let cursor: string | null = null;
  do {
    const page: git.DiffPage = yield* git.hunks(
      change,
      (hash) =>
        project.head.snapshot
          .bytes(hash)
          .pipe(Effect.catch(() => project.base.snapshot.bytes(hash))),
      cursor,
    );
    if (page.kind !== "text" || page.gaps.length) return { added: null, deleted: null };
    for (const line of page.lines) {
      if (line.op === "+") added++;
      if (line.op === "-") deleted++;
    }
    cursor = page.next;
  } while (cursor);

  return { added, deleted };
});

function tracked(start: Endpoint, end: Endpoint, path: string, from?: string) {
  return end.get(path)?.group || start.get(from ?? path)?.group;
}

export const proposed = Effect.fnUntraced(function* (
  project: Project,
  start: Endpoint,
  end: Endpoint,
) {
  const changes: git.HistoryChange[] = [];
  for (const change of project.revision.changes) {
    const from = change.before?.path;
    const path = change.after?.path ?? from;
    if (!path || !tracked(start, end, path, from)) continue;
    const { added, deleted } = yield* count(project, change);
    changes.push(from && from !== path ? { path, from, added, deleted } : { path, added, deleted });
  }
  return transitions(start, end, changes, true);
});

type Commit = git.ChangeWindow["commits"][number];
function policyChanged(commit: Commit) {
  const policy = (path: string) => path === "tenet.toml" || /(^|\/)\.gitattributes$/u.test(path);
  if (commit.entries?.some((e) => e.symlink)) return true;
  return commit.changes.some(
    (change) => policy(change.path) || (change.from && policy(change.from)),
  );
}

function advance(
  state: State,
  commit: Commit,
  blobs: ReadonlyMap<string, Uint8Array>,
  { gaps, historicalFile }: Classifier,
) {
  const files = new Map(state.files);
  for (const change of commit.changes) files.delete(change.from ?? change.path);
  if (!commit.entries) gaps.add("Missing transition metadata for " + commit.oid);
  for (const { path, oid } of commit.entries ?? []) {
    if (!oid || !category(path, "production")) continue;
    const bytes = blobs.get(oid);
    if (!bytes) {
      gaps.add("Missing historical blob for " + path);
      continue;
    }
    const item = historicalFile(path, oid, bytes, state.policy);
    if (item) files.set(path, item);
  }
  return { ...state, files };
}

function changedBlobs(commits: Commit[], head: string | null) {
  const ids = new Set<string>();
  for (const [index, commit] of commits.entries()) {
    if (checkpointAt(commit, head, commits.length - index)) continue;
    for (const { path, oid } of commit.entries ?? [])
      if (oid && category(path, "production")) ids.add(oid);
  }
  return ids;
}

function checkpointAt(commit: Commit, head: string | null, remaining: number, alias = false) {
  return commit.oid === head || remaining === 21 || policyChanged(commit) || alias;
}

function connected({ head, commits }: git.ChangeWindow, sha: string | null) {
  if (!head || head !== sha) return false;
  return commits.every((commit, i) => commit.oid === (i ? commits[i - 1]?.parent : head));
}

export const historical = Effect.fnUntraced(function* (
  project: Project,
  history: git.ChangeWindow,
  base: State,
  classify: Classifier,
) {
  if (!connected(history, project.revision.headSha)) return;
  const commits = history.commits
    .slice(0, 100)
    .filter((commit) => commit.parent !== null)
    .reverse();
  const first = commits[0]?.parent;
  if (!first) return;
  const { revision } = project;
  const load = Effect.fnUntraced(function* (oid: string) {
    if (oid === revision.baseSha) return base;
    const view = yield* git.captureSeed(revision.root, oid, history.head);
    if (view) return yield* classify.endpoint(view);
    return;
  });
  const initial = yield* load(first);
  if (!initial) return;
  let state = initial;
  const start = state.files;
  let recent = start;
  const steps: Transition[][] = [];
  const ids = changedBlobs(commits, history.head);
  const blobs = yield* git.captureHistory.blobs(revision.root, ids);
  for (const [index, commit] of commits.entries()) {
    const alias = commit.changes.some(state.affectsAlias);
    const checkpoint = checkpointAt(commit, history.head, commits.length - index, alias);
    const next: typeof initial | undefined = checkpoint
      ? yield* load(commit.oid)
      : advance(state, commit, blobs, classify);
    if (!next) return;
    steps.push(transitions(state.files, next.files, commit.changes, checkpoint));
    state = next;
    if (index === commits.length - 21) recent = next.files;
  }
  return { start, recent, end: state.files, steps };
});

export function inconsistent(change: Transition) {
  if (change.added === null || change.deleted === null) return true;
  if (change.before && change.deleted > change.before.lines) return true;
  if (change.after && change.added > change.after.lines) return true;
  return (
    change.before &&
    change.after &&
    change.before.lines - change.deleted !== change.after.lines - change.added
  );
}
