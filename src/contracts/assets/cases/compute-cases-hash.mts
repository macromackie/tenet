/** Computing the `cases` hash recorded in `receipt.json` for a clause. */
import { readFile } from 'node:fs/promises';
import { Option, Result, Schema } from 'effect';
import { hashBytes, hashSet, settle } from '../../../cases/index.mts';
import { readTreeSegments } from '../../../protocol/index.mts';
import {
  buildIoProblem,
  CasesFile,
  type ContractProblem,
  isNotFoundError,
} from '../../vocabulary/index.mts';
import { computeAssetHashes } from '../compute-asset-hashes.mts';
import { CASES_DIRECTORY } from '../constants.mts';
import { buildAssetFile } from '../json/index.mts';
import type { AssetFile } from '../types.mts';

/** Input of `computeCasesHash`. */
type ComputeCasesHashInput = Readonly<{
  clause: string;
  directory: string;
  root: string;
}>;

type ExtractTreesInput = Readonly<{ text: string }>;
type ReadOptionalBytesInput = Readonly<{ file: AssetFile }>;

type HashBytesWithTreesInput = Readonly<{
  bytes: Buffer;
  directory: string;
  name: string;
  root: string;
}>;

const CasesJson = Schema.fromJsonString(CasesFile);
const decodeCasesJson = Schema.decodeUnknownOption(CasesJson, { onExcessProperty: 'error' });

type CollectTreeInput = Readonly<{ tree: Option.Option<string> }>;

function readOptionalTreePath({ tree }: CollectTreeInput): Option.Option<string> {
  if (Option.isNone(tree)) {
    return Option.none();
  }

  const segments = readTreeSegments({ tree: tree.value });

  return Option.map(segments, (parts) => parts.join('/'));
}

function extractTreeFolders({ text }: ExtractTreesInput): readonly string[] {
  const decoded = decodeCasesJson(text);

  if (Option.isNone(decoded)) {
    return [];
  }

  const folders: string[] = [];

  for (const examCase of decoded.value.cases) {
    const tree = Option.fromUndefinedOr(examCase.tree);
    const folder = readOptionalTreePath({ tree });

    if (Option.isSome(folder)) {
      folders.push(folder.value);
    }
  }

  return folders;
}

async function readOptionalBytes({
  file,
}: ReadOptionalBytesInput): Promise<Result.Result<Option.Option<Buffer>, ContractProblem>> {
  async function readBytes(): Promise<Buffer> {
    return await readFile(file.disk);
  }

  const read = await settle({ run: readBytes });

  if (Result.isSuccess(read)) {
    const present = Option.some(read.success);

    return Result.succeed(present);
  }

  if (isNotFoundError({ error: read.failure })) {
    const absent = Option.none<Buffer>();

    return Result.succeed(absent);
  }

  const problem = buildIoProblem({ error: read.failure, path: file.shown });

  return Result.fail(problem);
}

async function hashBytesWithTrees({
  bytes,
  directory,
  name,
  root,
}: HashBytesWithTreesInput): Promise<Result.Result<Option.Option<string>, ContractProblem>> {
  const text = bytes.toString('utf-8');
  const folders = extractTreeFolders({ text });
  const treeHashes = await computeAssetHashes({ directory, folders, root });

  if (Result.isFailure(treeHashes)) {
    return Result.fail(treeHashes.failure);
  }

  const ownHash = hashBytes({ bytes });
  const combinedHashes = new Map([...treeHashes.success, [name, ownHash]]);
  const digest = hashSet({ hashes: combinedHashes });
  const present = Option.some(digest);

  return Result.succeed(present);
}

/**
 * Computes the set hash of `assets/cases/<clause>.json` and every file in the tree folders it names,
 * returning `Option.none()` when the clause has no cases file.
 */
export async function computeCasesHash({
  clause,
  directory,
  root,
}: ComputeCasesHashInput): Promise<Result.Result<Option.Option<string>, ContractProblem>> {
  const name = `${CASES_DIRECTORY}/${clause}.json`;
  const file = buildAssetFile({ directory, relative: name, root });
  const bytesResult = await readOptionalBytes({ file });

  if (Result.isFailure(bytesResult)) {
    return Result.fail(bytesResult.failure);
  }

  if (Option.isNone(bytesResult.success)) {
    const absent = Option.none<string>();

    return Result.succeed(absent);
  }

  return await hashBytesWithTrees({ bytes: bytesResult.success.value, directory, name, root });
}
