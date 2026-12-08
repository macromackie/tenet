/** Discovering and loading existing contracts from disk when callers do not pass pre-loaded contracts. */
import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Effect, Option, Result } from 'effect';
import { CONTRACTS_DIRECTORY, DEFAULT_STATE_DIRECTORY, PRIVATE_DIRECTORY } from '../../cases/index.mts';
import type { Receipt } from '../../protocol/index.mts';
import { ASSETS_DIRECTORY, CONTRACT_FILE, IO_CONCURRENCY, NOTES_FILE } from '../constants.mts';
import { parseDocument } from '../parse/index.mts';
import type { ExistingContract } from '../types.mts';
import { readReceipt } from './read-receipt.mts';

const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set(['.git', 'node_modules', 'target']);

/** Input of `readLocalContracts`. */
type ReadLocalContractsInput = { readonly isPrivate: boolean; readonly privateRoot?: string; readonly root: string };

type BuildExistingInput = {
  readonly directory: string;
  readonly document: string;
  readonly name: string;
  readonly notes: Option.Option<string>;
  readonly pack: Option.Option<string>;
  readonly receipt: Option.Option<Receipt>;
};

type AddNotesInput = { readonly contract: ExistingContract; readonly notes: Option.Option<string> };
type AddPackInput = { readonly contract: ExistingContract; readonly pack: Option.Option<string> };
type AddReceiptInput = { readonly contract: ExistingContract; readonly receipt: Option.Option<Receipt> };
type FinishContractInput = { readonly directory: string; readonly document: string; readonly name: string; readonly pack: Option.Option<string>; readonly root: string };
type ReadOneInput = { readonly directory: string; readonly root: string };
type UnderInput = { readonly rel: string; readonly root: string };
type DirListInput = { readonly disk: string; readonly formatName: (name: string) => string };
type WalkInput = { readonly prefix: string; readonly root: string };
type ReadTextInput = { readonly disk: string };
type JoinInput = { readonly child: string; readonly prefix: string };
type BaseInput = { readonly base: string };
type PrivateBaseInput = { readonly privateRoot: string; readonly root: string };

/** Map a missing file read error to `Option.none()`. */
function readMissingText(): Option.Option<never> {
  return Option.none();
}

/** Return an empty string array on unreadable directories. */
function readEmptyStrings(): readonly string[] {
  return [];
}

/** Return an empty `Dirent` array on unreadable directories. */
function readEmptyDirents(): readonly Dirent[] {
  return [];
}

/** Read a UTF-8 file, returning `Option.none()` when missing or unreadable. */
function readOptionalText({ disk }: ReadTextInput): Effect.Effect<Option.Option<string>> {
  async function tryRead(): Promise<string> {
    return await readFile(disk, 'utf-8');
  }

  const attempt = Effect.tryPromise({ catch: readMissingText, try: tryRead });

  return Effect.option(attempt);
}

/** Attach optional `notes` to `contract` when present. */
function addNotes({ contract, notes }: AddNotesInput): ExistingContract {
  if (Option.isNone(notes)) {
    return contract;
  }

  return { ...contract, notes: notes.value };
}

/** Attach optional `pack` to `contract` when present. */
function addPack({ contract, pack }: AddPackInput): ExistingContract {
  if (Option.isNone(pack)) {
    return contract;
  }

  return { ...contract, pack: pack.value };
}

/** Attach optional `receipt` to `contract` when present. */
function addReceipt({ contract, receipt }: AddReceiptInput): ExistingContract {
  if (Option.isNone(receipt)) {
    return contract;
  }

  return { ...contract, receipt: receipt.value };
}

/** Assemble an `ExistingContract` from its parsed fields and optional notes/pack/receipt. */
function buildExisting({ directory, document, name, notes, pack, receipt }: BuildExistingInput): ExistingContract {
  const base: ExistingContract = { directory, document, name };
  const addedNotes = addNotes({ contract: base, notes });
  const addedPack = addPack({ contract: addedNotes, pack });

  return addReceipt({ contract: addedPack, receipt });
}

/** Load notes and receipt for a parsed contract document and assemble `ExistingContract`. */
function finishContract({ directory, document, name, pack, root }: FinishContractInput): Effect.Effect<Option.Option<ExistingContract>> {
  return Effect.gen(function* () {
    const receipt = yield* Effect.promise(async () => await readReceipt({ directory, root }));
    const notesDisk = resolve(root, directory, ASSETS_DIRECTORY, NOTES_FILE);
    const notes = yield* readOptionalText({ disk: notesDisk });
    const built = buildExisting({ directory, document, name, notes, pack, receipt });

    return Option.some(built);
  });
}

/** Read one contract folder if its `CONTRACT.md` parses cleanly. */
function readOneContract({ directory, root }: ReadOneInput): Effect.Effect<Option.Option<ExistingContract>> {
  return Effect.gen(function* () {
    const docDisk = resolve(root, directory, CONTRACT_FILE);
    const document = yield* readOptionalText({ disk: docDisk });

    if (Option.isNone(document)) {
      return Option.none();
    }

    const parsed = Result.try(() => parseDocument({ path: `${directory}/${CONTRACT_FILE}`, text: document.value }));

    if (Result.isFailure(parsed)) {
      return Option.none();
    }

    const { name, pack } = parsed.success;

    return yield* finishContract({ directory, document: document.value, name, pack, root });
  });
}

/** List direct child directory paths under `disk`, formatted by `formatName` and sorted. */
function readChildDirs({ disk, formatName }: DirListInput): Effect.Effect<readonly string[]> {
  async function tryReadDir(): Promise<readonly string[]> {
    const kids = await readdir(disk, { withFileTypes: true });

    return kids.filter((kid) => kid.isDirectory()).map((kid) => formatName(kid.name)).toSorted();
  }

  const attempt = Effect.tryPromise({ catch: readEmptyStrings, try: tryReadDir });
  const optional = Effect.option(attempt);

  return Effect.map(optional, (found) => Option.getOrElse(found, () => readEmptyStrings()));
}

/** List direct child contract folders inside one `.contracts` directory. */
function listContractsUnder({ rel, root }: UnderInput): Effect.Effect<readonly string[]> {
  const disk = join(root, rel);

  function formatName(name: string): string {
    return `${rel}/${name}`;
  }

  return readChildDirs({ disk, formatName });
}

/** Join an optional prefix and child directory name. */
function joinPrefix({ child, prefix }: JoinInput): string {
  if (prefix.length === 0) {
    return child;
  }

  return `${prefix}/${child}`;
}

/** Resolve the disk path for a relative prefix under `root`. */
function resolveWalkDisk({ prefix, root }: WalkInput): string {
  if (prefix.length === 0) {
    return root;
  }

  return join(root, prefix);
}

/** Recursively discover `.contracts/<name>` folders across the project tree. */
function walkContractFolders({ prefix, root }: WalkInput): Effect.Effect<readonly string[]> {
  return Effect.gen(function* () {
    const disk = resolveWalkDisk({ prefix, root });

    async function tryReadDir(): Promise<readonly Dirent[]> {
      return await readdir(disk, { withFileTypes: true });
    }

    const attempt = Effect.tryPromise({ catch: readEmptyDirents, try: tryReadDir });
    const foundEntries = yield* Effect.option(attempt);
    const entries = Option.getOrElse(foundEntries, () => readEmptyDirents());
    const directories = entries.filter((entry) => entry.isDirectory() && !SKIPPED_DIRECTORIES.has(entry.name));

    const nested = yield* Effect.forEach(
      directories,
      (entry) => {
        const rel = joinPrefix({ child: entry.name, prefix });

        if (entry.name === CONTRACTS_DIRECTORY) {
          return listContractsUnder({ rel, root });
        }

        if (!entry.name.startsWith('.')) {
          return walkContractFolders({ prefix: rel, root });
        }

        const empty: readonly string[] = [];

        return Effect.succeed(empty);
      },
      { concurrency: IO_CONCURRENCY },
    );

    return nested.flat();
  });
}

/** List private contract folders directly under `base`. */
function listPrivateFolders({ base }: BaseInput): Effect.Effect<readonly string[]> {
  function formatName(name: string): string {
    return join(base, name);
  }

  return readChildDirs({ disk: base, formatName });
}

/** Resolve the private contract root folder, defaulting to `<root>/.tenet/private`. */
function resolvePrivateBase({ privateRoot, root }: PrivateBaseInput): string {
  if (privateRoot.length === 0) {
    return join(root, DEFAULT_STATE_DIRECTORY, PRIVATE_DIRECTORY);
  }

  return privateRoot;
}

/** List contract directories according to `isPrivate` and optional `privateRoot`. */
function listTargetDirectories({ isPrivate, privateRoot = '', root }: ReadLocalContractsInput): Effect.Effect<readonly string[]> {
  if (isPrivate) {
    const base = resolvePrivateBase({ privateRoot, root });

    return listPrivateFolders({ base });
  }

  const walked = walkContractFolders({ prefix: '', root });

  return Effect.map(walked, (found) => found.toSorted());
}

/** Load existing contracts from disk when the caller did not supply them. */
export async function readLocalContracts(input: ReadLocalContractsInput): Promise<readonly ExistingContract[]> {
  const program = Effect.gen(function* () {
    const dirs = yield* listTargetDirectories(input);
    const results = yield* Effect.forEach(dirs, (directory) => readOneContract({ directory, root: input.root }), { concurrency: IO_CONCURRENCY });

    return results.flatMap((found) => {
      if (Option.isNone(found)) {
        return [];
      }

      return [found.value];
    });
  });

  return await Effect.runPromise(program);
}
