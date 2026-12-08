/** Git diff discovery for `tenet check`: merge-base lookup, changed paths, and untracked files. */
import { execFile } from 'node:child_process';
import { Effect, Option } from 'effect';

/** Branches tried in order when `origin/HEAD` does not name a default branch. */
const DEFAULT_BRANCHES = ['origin/main', 'origin/master', 'main', 'master'] as const;

/** Maximum output buffer for git path listings (16 MiB). */
const MAX_GIT_OUTPUT_BYTES = 16_777_216;

/** What changed since the base commit: the base commit hash and sorted, deduplicated root-relative paths. */
export type GitChanges = Readonly<{ base: string; paths: readonly string[] }>;

/** Input of `findGitChanges`. */
type FindGitChangesInput = Readonly<{ pullRequest?: string; root: string }>;

type RunGitInput = Readonly<{ args: readonly string[]; root: string }>;
type VerifyCommitInput = Readonly<{ name: string; root: string }>;
type FindFirstCommitInput = Readonly<{ candidates: readonly string[]; root: string }>;
type CollectCandidatesInput = Readonly<{ pullRequest?: string; root: string }>;
type ReadPathsInput = Readonly<{ base: string; root: string }>;
type DecodeNulInput = Readonly<{ text: string }>;
type CombinePathsInput = Readonly<{ diffText: string; untrackedText: string }>;

async function runGit({ args, root }: RunGitInput): Promise<Option.Option<string>> {
  const effect = Effect.callback<Option.Option<string>>((resume) => {
    // oxlint-disable-next-line max-params -- `child_process.execFile` hands `(error, stdout)` to its callback.
    execFile('git', [...args], { cwd: root, encoding: 'utf-8', maxBuffer: MAX_GIT_OUTPUT_BYTES }, (error, stdout) => {
      if (error !== null) {
        const none = Option.none<string>();
        const failed = Effect.succeed(none);

        resume(failed);

        return;
      }

      const some = Option.some(stdout);
      const succeeded = Effect.succeed(some);

      resume(succeeded);
    });
  });

  return await Effect.runPromise(effect);
}

async function runGitTrimmed({ args, root }: RunGitInput): Promise<Option.Option<string>> {
  const raw = await runGit({ args, root });

  return Option.flatMap(raw, (text) => {
    const trimmed = text.trim();

    if (trimmed.length === 0) {
      return Option.none();
    }

    return Option.some(trimmed);
  });
}

async function verifyCommit({ name, root }: VerifyCommitInput): Promise<Option.Option<string>> {
  if (name.length === 0 || name.startsWith('-')) {
    return Option.none();
  }

  return await runGitTrimmed({ args: ['rev-parse', '--verify', '--quiet', `${name}^{commit}`], root });
}

async function collectCandidates({ pullRequest, root }: CollectCandidatesInput): Promise<readonly string[]> {
  if (pullRequest !== undefined) {
    return [`origin/${pullRequest}`, pullRequest];
  }

  const remoteHead = await runGitTrimmed({
    args: ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'],
    root,
  });

  const remoteList = Option.toArray(remoteHead);

  return [...remoteList, ...DEFAULT_BRANCHES];
}

async function findFirstCommit({ candidates, root }: FindFirstCommitInput): Promise<Option.Option<string>> {
  const work = Effect.forEach(
    candidates,
    (candidate) => Effect.promise(async () => await verifyCommit({ name: candidate, root })),
    { concurrency: 1 },
  );

  const resolved = await Effect.runPromise(work);
  const found = resolved.find((item) => Option.isSome(item));

  if (found === undefined) {
    return Option.none();
  }

  return found;
}

function splitNulPaths({ text }: DecodeNulInput): readonly string[] {
  return text.split('\0').filter((entry) => entry.length > 0);
}

function combineUniquePaths({ diffText, untrackedText }: CombinePathsInput): readonly string[] {
  const diffPaths = splitNulPaths({ text: diffText });
  const untrackedPaths = splitNulPaths({ text: untrackedText });
  const uniquePaths = new Set([...diffPaths, ...untrackedPaths]);

  return [...uniquePaths].toSorted();
}

async function readChangedPaths({ base, root }: ReadPathsInput): Promise<Option.Option<GitChanges>> {
  const diff = await runGit({
    args: ['diff', '--name-only', '--no-renames', '-z', '--relative', base, '--'],
    root,
  });

  if (Option.isNone(diff)) {
    return Option.none();
  }

  const untracked = await runGit({ args: ['ls-files', '--others', '--exclude-standard', '-z'], root });

  if (Option.isNone(untracked)) {
    return Option.none();
  }

  const paths = combineUniquePaths({ diffText: diff.value, untrackedText: untracked.value });

  return Option.some({ base, paths });
}

type CandidateOptionInput = Readonly<{ pullRequest: Option.Option<string>; root: string }>;

function buildCandidateInput({ pullRequest, root }: CandidateOptionInput): CollectCandidatesInput {
  if (Option.isNone(pullRequest)) {
    return { root };
  }

  return { pullRequest: pullRequest.value, root };
}

async function resolveBaseCommit({ pullRequest, root }: CollectCandidatesInput): Promise<Option.Option<string>> {
  const pullOption = Option.fromUndefinedOr(pullRequest);
  const input = buildCandidateInput({ pullRequest: pullOption, root });
  const candidates = await collectCandidates(input);
  const target = await findFirstCommit({ candidates, root });

  if (Option.isNone(target)) {
    return Option.none();
  }

  return await runGitTrimmed({ args: ['merge-base', 'HEAD', target.value], root });
}

/**
 * Finds the merge base and changed working-tree + untracked paths in `root`, or `Option.none()` when `root` is not a
 * git repository or has no discoverable base commit.
 */
export async function findGitChanges({ pullRequest, root }: FindGitChangesInput): Promise<Option.Option<GitChanges>> {
  const head = await verifyCommit({ name: 'HEAD', root });

  if (Option.isNone(head)) {
    return Option.none();
  }

  const pullOption = Option.fromUndefinedOr(pullRequest);
  const baseInput = buildCandidateInput({ pullRequest: pullOption, root });
  const base = await resolveBaseCommit(baseInput);

  if (Option.isNone(base)) {
    return Option.none();
  }

  return await readChangedPaths({ base: base.value, root });
}
