import { Effect, Schema } from "effect";
import { fingerprint, type Digest } from "./digest.ts";
import { gitError, run } from "./git-process.ts";
import { blobDigest, GitOid } from "./git.ts";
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
type BlobChange = { path: string; oid: string | null; symlink?: boolean };
export type HistoryCommit = {
  readonly entries?: readonly BlobChange[];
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

function raw(row: string, fields: Iterator<string, undefined>) {
  const match = /^\n?:\d{6} (\d{6}) ([a-f0-9]+) ([a-f0-9]+) ([ADMT]|R\d+)$/u.exec(row);
  if (!match || !validOid(match[2]) || !validOid(match[3])) return;
  const path = rawPath(fields, match[4]?.startsWith("R"));
  if (typeof path !== "string") return path;
  const oid = match[1] === "000000" ? null : match[3];
  return match[1] === "120000" ? { path, oid, symlink: true } : { path, oid };
}

function rawPath(fields: Iterator<string, undefined>, rename = false) {
  const first = fields.next().value;
  const path = rename ? fields.next().value : first;
  if (!path || !first || excluded(first) !== excluded(path)) return;
  if (excluded(path)) return null;
  if (!validPath(path) || !validPath(first)) return;
  return path;
}

type Frame = { entries: BlobChange[]; changes: HistoryChange[] };
function append(frame: Frame, row: string, fields: Iterator<string, undefined>) {
  if (/^\n?:/u.test(row)) {
    const item = raw(row, fields);
    if (item) frame.entries.push(item);
    return item !== undefined;
  }
  const item = change(row, fields);
  if (item) frame.changes.push(item);
  return item !== undefined;
}

function aligned({ changes, entries }: HistoryCommit) {
  return entries?.length === changes.length && changes.every((c, i) => entries[i]?.path === c.path);
}

function parse(output: string, head: string) {
  if (!output.endsWith("\0")) return null;
  const fields = output.slice(0, -1).split("\0").values();
  const commits: HistoryCommit[] = [];
  let expected: string | null = head;
  let current: Frame | undefined;
  for (const row of fields) {
    if (validOid(row)) {
      if (row !== expected || commits.length >= limit) return null;
      const parent = firstParent(fields.next().value);
      if (parent === undefined) return null;
      expected = parent;
      current = { entries: [], changes: [] };
      commits.push({ oid: row, parent, ...current });
    } else if (!current || !append(current, row, fields)) return null;
  }
  return commits.every(aligned) ? commits : null;
}

function logArgs(head: string, count: number) {
  return [
    "log",
    "--first-parent",
    "--diff-merges=first-parent",
    "--root",
    "--max-count=" + count,
    "--no-ext-diff",
    "--no-textconv",
    "--no-show-signature",
    "--no-notes",
    "--no-color",
    "--no-relative",
    "--find-renames",
    "--raw",
    "--no-abbrev",
    "--numstat",
    "-z",
    "--format=tformat:%H%x00%P",
    head,
    "--",
  ];
}

// First-parent diffs are independent. Keep one byte budget and validate the
// parent chain across all batches before exposing any of the window.
const readCommits = Effect.fnUntraced(function* (root: string, head: string) {
  const args = ["rev-list", "--first-parent", "--max-count=" + limit, head, "--"];
  const list = yield* run({ repo: root, args, options: { maxBytes: limit * 66 } });
  const ids = (yield* decode(list)).trim().split("\n");
  if (ids[0] !== head || ids.length > limit || !ids.every(validOid))
    return yield* gitError("Invalid Git revisions");
  const maxBytes = { remaining: 8 * 1024 * 1024 };
  const batch = 10;
  const starts: string[] = [];
  for (const [i, oid] of ids.entries()) if (i % batch === 0) starts.push(oid);
  const chunks = yield* Effect.forEach(
    starts,
    (oid) => run({ repo: root, args: logArgs(oid, batch), options: { maxBytes } }),
    { concurrency: 6 },
  );
  const commits = parse(yield* decode(Buffer.concat(chunks)), head);
  if (commits?.length !== ids.length || commits.some((c, i) => c.oid !== ids[i]))
    return yield* gitError("Invalid Git history");
  return commits;
});

const read = Effect.fnUntraced(function* (root: string, head: string) {
  const commits = yield* readCommits(root, head);
  const gaps: string[] = [];
  if (commits.at(-1)?.parent === null) {
    const shallow = yield* run({
      repo: root,
      args: ["rev-parse", "--is-shallow-repository"],
      options: { maxBytes: 16 },
    });
    if ((yield* decode(shallow)).trim() === "true") {
      // Git presents the shallow boundary as a root, counting the entire tree as added.
      commits.pop();
      gaps.push("Shallow Git history excludes the boundary commit");
    }
  }
  return window(head, commits, gaps);
});

const capture = Effect.fn("tenet.snapshot.captureHistory")(function* ({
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

function validHeader(header: string, oid: string, size: number) {
  return header === oid + " blob " + size && Number.isSafeInteger(size) && size >= 0;
}

// Keep historical source bytes out of the serialized change window.
const blobs = Effect.fn("tenet.snapshot.historyBlobs")(function* (
  root: string,
  ids: ReadonlySet<string>,
) {
  const values = new Map<string, Uint8Array>();
  if (!ids.size) return values;
  if (![...ids].every(validOid)) return yield* gitError("Invalid historical blob ID");
  const input = new Blob([[...ids].join("\n"), "\n"]);
  const data = yield* run({
    repo: root,
    args: ["cat-file", "--batch", "--buffer"],
    options: { input, maxBytes: 128 * 1024 * 1024 },
  });
  let offset = 0;
  for (const oid of ids) {
    const lf = data.indexOf(10, offset);
    if (lf < 0) return yield* gitError("Missing history blob");
    const header = yield* decode(data.subarray(offset, lf));
    const size = Number(header.split(" ")[2]);
    const end = lf + 1 + size;
    if (!validHeader(header, oid, size) || data[end] !== 10)
      return yield* gitError("Invalid history blob");
    const bytes = data.subarray(lf + 1, end);
    if (blobDigest(bytes, oid) !== oid) return yield* gitError("Corrupt history blob");
    values.set(oid, bytes);
    offset = end + 1;
  }
  if (offset !== data.length) return yield* gitError("Unexpected history blob");
  return values;
});

export const captureHistory = Object.assign(capture, { blobs });
