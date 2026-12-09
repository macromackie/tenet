/** Scopes each candidate check's recorded file hashes to the files it uses plus shared `checks/lib/` helpers. */
import { readFile } from 'node:fs/promises';
import { basename, join, parse } from 'node:path';
import { Effect, Exit } from 'effect';
import { readAssetHashes, readContractPath } from '../cases/index.mts';
import { type CheckEntry, SHARED_LIB_PREFIX } from '../protocol/index.mts';
import type { RunScriptExamInput } from './types.mts';

/** Matches `checks/...` paths referenced anywhere in a check's argv, including inline shell commands. */
const CHECK_PATH_PATTERN = /(?:^|[\s\/'"`\(=])(?<rel>checks\/[^\s'"`\);,\u0026\|]+)/gv;

/** Escapes special regular-expression characters when constructing boundary-aware matchers. */
const REGEX_META = /[.*+?^$\{\}\(\)\|\[\]\\]/gv;

/** Input of `hashCandidateChecks`. */
type HashCandidateChecksInput = Pick<RunScriptExamInput, 'checks' | 'contract' | 'root'>;

type ScopeCheckFilesInput = {
  readonly assets: string;
  readonly check: CheckEntry;
  readonly hashes: ReadonlyMap<string, string>;
};

type ExpandReferencedFilesInput = {
  readonly assets: string;
  readonly hashes: ReadonlyMap<string, string>;
  readonly initial: readonly string[];
};

type ReadFileTextInput = { readonly file: string };
type CollectMatchesInput = { readonly allPaths: readonly string[]; readonly includedPaths: ReadonlySet<string>; readonly source: string };
type ReferenceMatchInput = { readonly needle: string; readonly source: string };
type StemMatchInput = { readonly source: string; readonly stem: string };
type IsSiblingReferencedInput = { readonly candidate: string; readonly source: string };

/** Extracts any `checks/...` asset paths referenced directly in a check's `run` command. */
function listArgvCheckPaths(run: readonly string[]): readonly string[] {
  const paths: string[] = [];

  for (const arg of run) {
    for (const match of arg.matchAll(CHECK_PATH_PATTERN)) {
      const rel = match.groups?.['rel'];

      if (rel !== undefined) {
        paths.push(rel);
      }
    }
  }

  return paths;
}

/** Reads a check file as UTF-8 text, returning an empty string when unreadable. */
async function readFileText({ file }: ReadFileTextInput): Promise<string> {
  const reading = Effect.tryPromise(async () => await readFile(file, 'utf-8'));
  const exit = await Effect.runPromiseExit(reading);

  if (Exit.isSuccess(exit)) {
    return exit.value;
  }

  return '';
}

function escapeRegex(text: string): string {
  return text.replace(REGEX_META, String.raw`\$&`);
}

function hasExactReference({ needle, source }: ReferenceMatchInput): boolean {
  const escaped = escapeRegex(needle);
  const pattern = new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, 'v');

  return pattern.test(source);
}

function hasModuleStemReference({ source, stem }: StemMatchInput): boolean {
  const escaped = escapeRegex(stem);
  const pythonImport = new RegExp(`(?:^|[\\s;\\(])(?:import\\s+(?:[\\w.,\\s]*,\\s*)?(?:[\\w.]+\\.)?|from\\s+(?:\\.*\\s*)?(?:[\\w.]+\\.)?)${escaped}(?![A-Za-z0-9_])`, 'v');
  const pythonFromImport = new RegExp(`(?:^|[\\s;\\(])from\\s+[\\w.]+\\s+import\\s+[^;\\n]*(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, 'v');
  const relativePath = new RegExp(`['"\`]\\.\\.?\\/(?:[\\w.\\-]+\\/)*${escaped}['"\`]`, 'v');

  return pythonImport.test(source) || pythonFromImport.test(source) || relativePath.test(source);
}

function isSiblingReferenced({ candidate, source }: IsSiblingReferencedInput): boolean {
  const fileName = basename(candidate);

  if (hasExactReference({ needle: candidate, source }) || hasExactReference({ needle: fileName, source })) {
    return true;
  }

  const stem = parse(fileName).name;

  if (stem.length === 0 || stem === fileName) {
    return false;
  }

  return hasModuleStemReference({ source, stem });
}

function collectReferencedSiblings({ allPaths, includedPaths, source }: CollectMatchesInput): readonly string[] {
  return allPaths.filter((candidate) => !includedPaths.has(candidate) && isSiblingReferenced({ candidate, source }));
}

type ReadNextReferencedInput = {
  readonly allPaths: readonly string[];
  readonly assets: string;
  readonly current: string;
  readonly includedPaths: ReadonlySet<string>;
};

async function readNextReferenced({ allPaths, assets, current, includedPaths }: ReadNextReferencedInput): Promise<readonly string[]> {
  const file = join(assets, current);
  const source = await readFileText({ file });

  return collectReferencedSiblings({ allPaths, includedPaths, source });
}

/**
 * Follows static references from a check's files to sibling files under `assets/checks/` so helper scripts sourced or
 * imported by a check are always hashed with it, while unrelated sibling checks remain excluded.
 */
async function expandReferencedFiles({ assets, hashes, initial }: ExpandReferencedFilesInput): Promise<readonly string[]> {
  const includedPaths = new Set(initial);
  const queue = [...includedPaths];
  const allPaths = [...hashes.keys()];

  for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
    // oxlint-disable-next-line no-await-in-loop -- BFS over a handful of check files under one contract.
    const nextPaths = await readNextReferenced({ allPaths, assets, current, includedPaths });

    for (const nextPath of nextPaths) {
      includedPaths.add(nextPath);
      queue.push(nextPath);
    }
  }

  return [...includedPaths].toSorted();
}

/**
 * Binds one check's `files` strictly to the files it declares or invokes, any sibling helpers those files reference,
 * plus any shared `checks/lib/` helpers. Falls back to all files under `assets/checks/` only when the check names none.
 */
async function buildScopedCheckFiles({ assets, check, hashes }: ScopeCheckFilesInput): Promise<Readonly<Record<string, string>>> {
  const declared = Object.keys(check.files);
  const fromRun = listArgvCheckPaths(check.run);
  const own = [...new Set([...declared, ...fromRun])].filter((path) => hashes.has(path));

  if (own.length === 0) {
    // ast-grep-ignore: object-from-entries-typescript -- The receipt format keeps a check's files as a plain object.
    return Object.fromEntries(hashes);
  }

  const shared = [...hashes.keys()].filter((path) => path.startsWith(SHARED_LIB_PREFIX));
  const scoped = await expandReferencedFiles({ assets, hashes, initial: [...own, ...shared] });

  const entries = scoped.flatMap((path): readonly (readonly [string, string])[] => {
    const hash = hashes.get(path);

    if (hash === undefined) {
      return [];
    }

    return [[path, hash]];
  });

  // ast-grep-ignore: object-from-entries-typescript -- The receipt format keeps a check's files as a plain object.
  return Object.fromEntries(entries);
}

/** Reads file hashes under `assets/checks/` and scopes each candidate check to its own files plus shared `checks/lib/`. */
export async function hashCandidateChecks({ checks, contract, root }: HashCandidateChecksInput): Promise<RunScriptExamInput['checks']> {
  const assets = readContractPath({ contract, path: 'assets', root });
  const hashes = await readAssetHashes({ assets, folders: ['checks'] });
  const hashed: CheckEntry[] = [];

  for (const check of checks) {
    // oxlint-disable-next-line no-await-in-loop -- Candidate checks per clause are few and hashed in order.
    const files = await buildScopedCheckFiles({ assets, check, hashes });

    hashed.push({ files, run: check.run });
  }

  return hashed;
}
