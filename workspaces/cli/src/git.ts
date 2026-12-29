// The repository as it was when the check started, and what the change did to it. Everything here is asked of git.
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export type Line = { path: string; line: number; code: string };
export type Change = {
  path: string;
  /** Git mode and object ID. A rewrite can leave both line counts unchanged. */
  version: string;
  /** The old path of a renamed file. */
  from?: string;
  status: "added" | "edited" | "deleted" | "renamed";
  added: number;
  removed: number;
};

/** Tenet cannot start or go on, and the message tells whoever ran it why. */
export class CannotRun extends Error {}

/** The base that makes the whole repository count as the change. */
export const EVERYTHING = "everything";
const MAIN_BRANCHES = ["origin/HEAD", "origin/main", "origin/master", "main", "master"];
const SEARCH_LINES = 120;

/** Where a snapshot is kept, as plain data, so that another thread can open it too. */
export type Frozen = {
  root: string;
  tree: string;
  /** The commit or tree that the change started from. */
  from: string;
  /** What that was worked out from: the name of a commit, or EVERYTHING. */
  base: string;
  /** What points git at the temporary store. */
  env: { GIT_INDEX_FILE: string; GIT_OBJECT_DIRECTORY: string; GIT_ALTERNATE_OBJECT_DIRECTORIES: string };
  paths: Set<string>;
  changes: Change[];
};
export type Snapshot = ReturnType<typeof open>;

// Whoever runs Tenet may have told git to print colours, columns or converted text. "diff-tree" is for scripts, and does not listen.
const COMPARE = ["diff-tree", "-r", "-M", "--no-ext-diff"];
const SEARCH = ["grep", "-n", "-I", "--no-color", "--no-column"];

/** Where snapshots are kept. They go when this process does, also when it is stopped halfway. */
const stores = new Set<string>();
process.on("exit", () => {
  for (const store of stores) rmSync(store, { recursive: true, force: true });
});

export const rootOf = (cwd: string): string => run(cwd, ["rev-parse", "--show-toplevel"]).trim();

/** Store the working tree, new files included, as one git tree in a temporary object store. */
export function freeze(cwd: string, base?: string): Snapshot {
  const root = rootOf(cwd);
  const gitPath = (name: string) => resolve(root, run(root, ["rev-parse", "--git-path", name]).trim());
  const index = gitPath("index");
  const store = mkdtempSync(join(tmpdir(), "tenet-"));
  stores.add(store);
  const env = {
    GIT_INDEX_FILE: join(store, "index"),
    GIT_OBJECT_DIRECTORY: store,
    GIT_ALTERNATE_OBJECT_DIRECTORIES: gitPath("objects"),
  };
  const git = (args: string[], input?: string) => run(root, args, { env, input });
  // Git takes a file as unchanged when it is older than the index, so the copy has to keep the age of the original.
  if (existsSync(index)) cpSync(index, env.GIT_INDEX_FILE, { preserveTimestamps: true });
  git(["add", "-A"]);
  const tree = git(["write-tree"]).trim();
  // What an unfinished merge brings in is not part of the change.
  const merging = existsSync(join(dirname(index), "MERGE_HEAD")) ? ["MERGE_HEAD"] : [];
  const start = baseOf(git, base, ["HEAD", ...merging]);
  return between({ root, env }, tree, start);
}

type Store = Pick<Frozen, "root" | "env">;

function between({ root, env }: Store, tree: string, start: Pick<Frozen, "from" | "base">): Snapshot {
  const git = (args: string[]) => run(root, args, { env });
  const paths = new Set(split(git(["ls-tree", "-r", "-z", "--name-only", tree])));
  const changes = changesBetween((args) => git([...COMPARE, ...args, start.from, tree]));
  return open({ root, tree, ...start, env, paths, changes });
}

/** What one commit did, in the code as that commit left it. A merge did what it brought to its first parent. */
export function commitOf({ root, env }: Store, commit: string): Snapshot {
  const find = (ref: string) =>
    attempt(() => run(root, ["rev-parse", "--verify", "--quiet", ref], { env }).trim());
  const tree = find(`${commit}^{tree}`);
  const parent = find(`${commit}^1`);
  if (tree && parent) return between({ root, env }, tree, { from: parent, base: parent });
  throw new CannotRun(
    `There is no commit called ${commit} with a commit before it in this clone. Fetch more history, or name another one.`,
  );
}

/** The latest commits before the change, newest first. One without a parent in this clone is left out, because nobody can tell what it did. */
export function history({ root, env, from, base }: Frozen) {
  if (base === EVERYTHING) return [];
  const format = "--format=%x01%h%x02%T%x02%P%x02%s%x02%b%x02";
  const log = ["log", "-z", "--first-parent", "-m", "--name-only", "--max-count=300", format, from];
  return split(run(root, log, { env }), "\x01").flatMap((entry) => {
    const [commit = "", tree = "", parent, subject = "", body = "", files = ""] = entry.split("\x02");
    // GitHub puts the title of a pull request below "Merge pull request #12 from ...".
    const title = (subject.startsWith("Merge ") && body.split("\n")[0]) || subject;
    return parent ? [{ commit, tree, title, paths: split(files.replace("\0\n", "")) }] : [];
  });
}

export function open(frozen: Frozen) {
  const { root, tree, from, env, changes } = frozen;
  const git = (args: string[], input?: string) => run(root, args, { env, input });

  /** The text of many files at once. A missing or binary file is left out, and so is a path that leaves the repository. */
  function readAll(wanted: Iterable<string>, ref = tree): Map<string, string> {
    const names = [...wanted].filter((path) => !/\n|^\.\.?(\/|$)/.test(path));
    const out = runBytes(root, ["cat-file", "--batch"], {
      env,
      input: names.map((path) => `${ref}:${path}\n`).join(""),
    });
    const files = new Map<string, string>();
    let at = 0;
    for (const path of names) {
      const headEnd = out.indexOf(10, at);
      const head = out.subarray(at, headEnd).toString();
      at = headEnd + 1;
      const object = /^\S+ (\S+) (\d+)$/.exec(head);
      if (!object) continue;
      const size = Number(object[2]);
      const start = at;
      at += size + 1;
      if (object[1] !== "blob") continue;
      const text = out.toString("utf8", start, start + size);
      if (isText(text)) files.set(path, text);
    }
    return files;
  }

  const texts = new Map<string, string | undefined>();
  function read(path: string, ref = tree): string | undefined {
    const name = (each: string) => `${ref}:${each}`;
    if (!texts.has(name(path))) {
      // Whoever wants one of the changed files soon wants the others, and git reads them all in the time it needs for one.
      const wanted = new Set([path]);
      for (const change of changes) if (!texts.has(name(change.path))) wanted.add(change.path);
      const found = readAll(wanted, ref);
      for (const each of wanted) texts.set(name(each), found.get(each));
    }
    return texts.get(name(path));
  }
  /** Each changed text file with its lines marked as added or removed, and `context` unchanged lines around them. */
  function patchesWith(context: number): Map<string, string> {
    const byPath = new Map(changes.map((change) => [change.path, ""]));
    for (const patch of git([...COMPARE, `-U${context}`, from, tree]).split(/(?<=\n)(?=diff --git )/)) {
      const start = patch.indexOf("\n@@ ");
      const [, old = "", now = ""] = /^--- (.+?)\t?\n\+\+\+ (.+?)\t?$/m.exec(patch) ?? [];
      const path = unquote(now === "/dev/null" ? old : now).slice("b/".length);
      if (start >= 0 && byPath.has(path)) byPath.set(path, patch.slice(start + 1));
    }
    return byPath;
  }
  const patches = new Map<number, Map<string, string>>();
  return {
    ...frozen,
    frozen,
    readAll,
    read: (path: string) => read(path),
    readBase: (path: string) => read(path, from),
    /** The previous working tree may now be a commit. Uncommitted trees usually disappear after review. */
    editsSince(previous: string, paths: string[]): string | undefined {
      if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(previous)) return;
      const scope = paths.filter(Boolean).map((path) => ":(literal)" + path);
      // Only quote current text. Even the trailing function name in a hunk header can come from the old tree.
      return attempt(() =>
        git([...COMPARE, "-U0", previous, tree, "--", ...scope])
          .replaceAll(/^-[^\n]*\n?/gm, "")
          .replaceAll(/^(@@ [^\n]*? @@)[^\n]*/gm, "$1"),
      );
    },
    diffs: (context: number) => patches.getOrInsertComputed(context, patchesWith),
    /** The added and removed lines of a changed file, or nothing when it did not change. */
    changedLines(path: string): string | undefined {
      return this.diffs(0)
        .get(path)
        ?.replaceAll(/^(@@.*\n|\\.*\n?|[+-])/gm, "");
    },
    /** Candidate lines for the identifiers collected by the measurement pass. */
    mentions(names: string[]): Line[] {
      if (names.length === 0) return [];
      // One pattern, because git tries a list of them one by one.
      const found = attempt(() => git([...SEARCH, "-E", "-f", "-", tree], names.join("|")));
      return split(found ?? "", "\n").map((match) => {
        const [, path = "", line, code = ""] = match.slice(tree.length + 1).match(/^(.+?):(\d+):(.*)$/) ?? [];
        return { path, line: Number(line), code };
      });
    },
    /** Lines that match a pattern, as `path:line:text`. `path=line=text` says what they are in. */
    async search(pattern: string, within = ""): Promise<string> {
      // Reviewers like to write "src/{a,b}/**", and git takes a brace for part of a name.
      const scope = within ? Bun.$.braces(within).map((path) => `:(glob)${path}`) : [];
      // Git's extended expressions can silently treat a word boundary as a literal b.
      const dialect = /\\[bBdDsSwW]/.test(pattern.replaceAll("\\\\", "")) ? "-P" : "-E";
      const grep = (...how: string[]) =>
        startGit(root, [...SEARCH, dialect, ...how, tree, "--", ...scope], env);
      const { status, stdout, stderr } = await grep("--show-function", "-e", pattern);
      if (status === 1) {
        const nothingThere = within && (await grep("-q", "-e", "")).status === 1;
        return nothingThere ? `No file matches ${within}, so nothing was searched.` : "No matches.";
      }
      if (status !== 0) return `Search failed: ${stderr.trim() || "it took too long"}. Try a plain name.`;
      const lines = split(stdout, "\n").map((line) => line.slice(tree.length + 1, tree.length + 300));
      const rest = lines.length - SEARCH_LINES;
      if (rest > 0) lines.splice(SEARCH_LINES, rest, `(${rest} more lines; narrow the search)`);
      return lines.join("\n");
    },
    [Symbol.dispose]() {
      rmSync(env.GIT_OBJECT_DIRECTORY, { recursive: true, force: true });
      stores.delete(env.GIT_OBJECT_DIRECTORY);
    },
  };
}

/** The name works before the first commit too. Without a branch it is "HEAD". */
export const currentBranch = (root: string): string =>
  run(root, ["branch", "--show-current"]).trim() || "HEAD";

/** Paths ordered by how close their folder is to a changed file: the same folder first, then the ones around it. */
export function nearest(paths: Iterable<string>, changes: Change[]): string[] {
  const folders = new Set(changes.flatMap(({ path }) => parents(path)));
  const distance = (path: string) => parents(path).findIndex((folder) => folders.has(folder));
  return [...paths]
    .map((path) => ({ path, distance: distance(path) }))
    .toSorted((a, b) => a.distance - b.distance)
    .map(({ path }) => path);
}

/** The folders that hold a path, innermost first, ending with the root. */
function parents(path: string): string[] {
  const parts = path.split("/").slice(0, -1);
  const folders = [""];
  for (const part of parts) folders.unshift(folders[0] ? `${folders[0]}/${part}` : part);
  return folders;
}

/** The commit that the work in `heads` started from. */
function baseOf(
  git: (args: string[], input?: string) => string,
  wanted: string | undefined,
  heads: string[],
): Pick<Frozen, "from" | "base"> {
  const exists = (ref: string) => attempt(() => git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]));
  if (wanted === EVERYTHING || !exists("HEAD")) return { from: git(["mktree"], "").trim(), base: EVERYTHING };
  const base = wanted ?? MAIN_BRANCHES.find(exists) ?? "HEAD";
  const from = attempt(() => git(["merge-base", base, ...heads]).trim());
  if (from) return { from, base };
  throw new CannotRun(
    exists(base)
      ? `HEAD and ${base} share no commit in this clone. Fetch more history, or pass --base <commit>.`
      : `There is no commit called ${base}.`,
  );
}

function changesBetween(diff: (args: string[]) => string): Change[] {
  // Git lists every status first (":… M", path) and then every size ("3\t1\tpath"). A rename has two paths in both.
  const records = split(diff(["--raw", "--no-abbrev", "--numstat", "-z"]));
  const changes = new Map<string, Change>();
  for (let at = 0; at < records.length; at++) {
    const record = records[at] ?? "";
    if (record.startsWith(":")) {
      const [, newMode, , newObject, action] = record.split(" ");
      const letter = action?.[0];
      const from = letter === "R" ? records[++at] : undefined;
      const path = records[++at] ?? "";
      const status = letter === "A" ? "added" : letter === "D" ? "deleted" : from ? "renamed" : "edited";
      changes.set(path, {
        path,
        version: `${newMode} ${newObject}`,
        ...(from ? { from } : {}),
        status,
        added: 0,
        removed: 0,
      });
    } else {
      const [, added, removed, path] = /^(\S+)\t(\S+)\t(.*)$/s.exec(record) ?? [];
      const change = changes.get(path || records[(at += 2)] || "");
      // A binary file has "-" for both counts.
      if (change) Object.assign(change, { added: Number(added) || 0, removed: Number(removed) || 0 });
    }
  }
  return [...changes.values()];
}

/** Git writes a path that holds a quote, a backslash or a control character between quotes, with escapes as in C. */
function unquote(path: string): string {
  if (!path.startsWith('"')) return path;
  return path
    .slice(1, -1)
    .replaceAll(/\\([0-3]\d\d|.)/g, (_all, code: string) =>
      code.length === 3
        ? String.fromCharCode(Number.parseInt(code, 8))
        : ("\x07\b\t\n\v\f\r"["abtnvfr".indexOf(code)] ?? code),
    );
}

/** Git's own rule for telling text from a binary file. */
const isText = (content: string) => !content.slice(0, 8000).includes("\0");

type Options = { env?: Record<string, string>; input?: string | undefined };

const command = (cwd: string, args: string[]) => ["git", "-C", cwd, "-c", "core.quotePath=false", ...args];

/** Git calls made while reviewers are answering must not hold up the others, so this one does not block. */
async function startGit(cwd: string, args: string[], env: Record<string, string>) {
  const git = Bun.spawn(command(cwd, args), { env: { ...Bun.env, ...env }, stderr: "pipe", timeout: 10_000 });
  const [stdout, stderr, status] = await Promise.all([git.stdout.text(), git.stderr.text(), git.exited]);
  return { status, stdout, stderr };
}

function runBytes(cwd: string, args: string[], { env, input = "" }: Options = {}): Buffer {
  const { success, stdout, stderr } = Bun.spawnSync(command(cwd, args), {
    env: { ...Bun.env, ...env },
    stdin: Buffer.from(input),
  });
  if (success) return stdout;
  throw new CannotRun(stderr.toString().trim() || `git ${args[0]} failed`);
}

const run = (cwd: string, args: string[], options?: Options) => runBytes(cwd, args, options).toString();
const split = (text: string, by = "\0") => text.split(by).filter(Boolean);

function attempt<T>(work: () => T): T | undefined {
  try {
    return work();
  } catch {
    return undefined;
  }
}
