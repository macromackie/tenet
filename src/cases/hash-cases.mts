import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Option, Result, Schema } from 'effect';
import { type Case, CasesFile, readTreeSegments } from '../protocol/index.mts';
import { hashBytes } from './hash-bytes.mts';
import { hashSet } from './hash-set.mts';
import { readAssetHashes } from './read-asset-hashes.mts';
import { settle } from './settle.mts';

const CasesText = Schema.fromJsonString(CasesFile);
const decodeCasesText = Schema.decodeUnknownOption(CasesText, { onExcessProperty: 'error' });

/** Input of the cases hash: the contract's `assets/` folder and the clause id. */
type HashCasesInput = Readonly<{ assets: string; clause: string }>;

type ReadTreeFolderInput = Readonly<{ exam: Case }>;

/** The folder of a case's tree under `assets/`, or nothing for a case without a tree or with a refused one. */
function readTreeFolder({ exam }: ReadTreeFolderInput): readonly string[] {
  const tree = Option.fromUndefinedOr(exam.tree);
  const segments = Option.flatMap(tree, (name) => readTreeSegments({ tree: name }));
  const folder = Option.map(segments, (parts) => parts.join('/'));

  return Option.toArray(folder);
}

/** The tree folders a cases file names. A file that does not decode names none, and the exam refuses it elsewhere. */
function readTrees(text: string): readonly string[] {
  const decoded = decodeCasesText(text);
  const cases = Option.toArray(decoded).flatMap((file) => file.cases);

  return cases.flatMap((exam) => readTreeFolder({ exam }));
}

type ReadCasesBytesInput = Readonly<{ path: string }>;

/** The bytes of a cases file, or none when there is no such file. */
async function readCasesBytes({ path }: ReadCasesBytesInput): Promise<Option.Option<Buffer>> {
  async function readCases(): Promise<Buffer> {
    return await readFile(path);
  }

  const read = await settle({ run: readCases });

  return Result.getSuccess(read);
}

type HashCasesBytesInput = Readonly<{ assets: string; bytes: Buffer; name: string }>;

type HashOwnBytesInput = Readonly<{ bytes: Buffer; name: string }>;

function hashOwnBytes({ bytes, name }: HashOwnBytesInput): readonly [string, string] {
  const hash = hashBytes({ bytes });

  return [name, hash];
}

async function hashCasesBytes({ assets, bytes, name }: HashCasesBytesInput): Promise<string> {
  const text = bytes.toString('utf-8');
  const folders = readTrees(text);
  const trees = await readAssetHashes({ assets, folders });
  const own = hashOwnBytes({ bytes, name });
  const hashes = new Map([...trees, own]);

  return hashSet({ hashes });
}

/**
 * The hash a receipt's exam records as `cases`: the set hash of `cases/<clause>.json` and of every file in the trees
 * it names, keyed by path under `assets/`. None when the clause has no cases file.
 */
export async function hashCases({ assets, clause }: HashCasesInput): Promise<Option.Option<string>> {
  const name = `cases/${clause}.json`;
  const path = join(assets, name);
  const read = await readCasesBytes({ path });

  if (Option.isNone(read)) {
    return Option.none();
  }

  const hash = await hashCasesBytes({ assets, bytes: read.value, name });

  return Option.some(hash);
}
