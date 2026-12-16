import { Effect, Schema } from "effect";
import { fingerprint, type Digest } from "./digest.ts";
import { gitError, run } from "./git-process.ts";
import { GitOid } from "./git.ts";
import { Path, type Revision } from "./model.ts";
import { decode, excluded } from "./paths.ts";

const limit = 100;
const validOid = Schema.is(GitOid);
const validPath = Schema.is(Path);

export type HistoryChange = {
  readonly path: string;
  readonly from?: string;
  readonly added: number | null;
  readonly deleted: number | null;
};
export type HistoryCommit = {
  readonly oid: string;
  readonly parent: string | null;
  readonly changes: readonly HistoryChange[];
};
export type ChangeWindow = {
  readonly head: string | null;
  readonly commits: readonly HistoryCommit[];
  readonly partial: boolean;
  readonly gaps: readonly string[];
  readonly digest: Digest;
};

function window(head: string | null, commits: HistoryCommit[], gaps: string[]): ChangeWindow {
  const body = { head, commits, gaps, partial: gaps.length > 0 };
  return { ...body, digest: fingerprint(["history/1", body]) };
}

function numstat(row: string) {
  const match = /^\n?(?:(\d+)\t(\d+)|-\t-)\t(.*)$/su.exec(row);
  if (!match) return null;
  const added = match[1] === undefined ? null : Number(match[1]);
  const deleted = match[2] === undefined ? null : Number(match[2]);
  if (!Number.isSafeInteger(added ?? 0) || !Number.isSafeInteger(deleted ?? 0)) return null;
  return { name: match[3], added, deleted };
}

function paths(name: string | undefined, fields: Iterator<string, undefined>) {
  if (name) return { path: name, from: null };
  // With -z, an empty path introduces two more fields, even for names containing tabs.
  return { from: fields.next().value, path: fields.next().value };
}

function change(
  row: string,
  fields: Iterator<string, undefined>,
): HistoryChange | null | undefined {
  const stats = numstat(row);
  if (!stats) return undefined;
  const { name, added, deleted } = stats;
  const { path, from } = paths(name, fields);
  if (!path) return undefined;
  if (excluded(path)) return null;
  if (!validPath(path)) return undefined;
  if (from === undefined) return undefined;
  if (from === null || excluded(from)) return { path, added, deleted };
  if (!validPath(from)) return undefined;
  return { path, from, added, deleted };
}

function firstParent(value: string | undefined) {
  if (value === "") return null;
  const parents = value?.split(" ");
  return parents?.every(validOid) ? parents[0] : undefined;
}

function parse(output: string, head: string) {
  if (!output.endsWith("\0")) return null;
  const fields = output.slice(0, -1).split("\0").values();
  const commits: HistoryCommit[] = [];
  let expected: string | null = head;
  let changes: HistoryChange[] = [];
  for (const row of fields) {
    if (validOid(row)) {
      if (row !== expected || commits.length >= limit) return null;
      const parent = firstParent(fields.next().value);
      if (parent === undefined) return null;
      expected = parent;
      changes = [];
      commits.push({ oid: row, parent, changes });
    } else {
      if (!commits.length) return null;
      const item = change(row, fields);
      if (item === undefined) return null;
      if (item) changes.push(item);
    }
  }
  return commits;
}

const read = Effect.fnUntraced(function* (root: string, head: string) {
  const args = [
    "log",
    "--first-parent",
    "--diff-merges=first-parent",
    "--root",
    "--max-count=" + limit,
    "--no-ext-diff",
    "--no-textconv",
    "--no-show-signature",
    "--no-notes",
    "--no-color",
    "--no-relative",
    "--find-renames",
    "--numstat",
    "-z",
    "--format=tformat:%H%x00%P",
    head,
    "--",
  ];
  const data = yield* run(root, args, { maxBytes: 8 * 1024 * 1024 });
  const commits = parse(yield* decode(data), head);
  if (!commits?.length) return yield* gitError("Invalid Git history");
  const gaps: string[] = [];
  if (commits.at(-1)?.parent === null) {
    const shallow = yield* run(root, ["rev-parse", "--is-shallow-repository"], { maxBytes: 16 });
    if ((yield* decode(shallow)).trim() === "true") {
      // Git presents the shallow boundary as a root, counting the entire tree as added.
      commits.pop();
      gaps.push("Shallow Git history excludes the boundary commit");
    }
  }
  return window(head, commits, gaps);
});

export const captureHistory = Effect.fn("tenet.snapshot.captureHistory")(function* ({
  root,
  headSha,
}: Pick<Revision, "root" | "headSha">) {
  if (!validOid(headSha)) return window(null, [], ["No captured Git commit"]);
  return yield* read(root, headSha).pipe(
    Effect.catch(() =>
      Effect.succeed(window(headSha, [], ["Git history unavailable or exceeds limits"])),
    ),
  );
});
