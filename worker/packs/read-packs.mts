/** Reading the packs under `workspaces/core/packs/`: each `pack.toml` and each contract folder. */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Option, Result, Schema } from 'effect';
import { settle } from '../cases/index.mts';
import { Receipt } from '../protocol/index.mts';
import { parseContract } from './parse-contract.mts';
import type { Pack, PackContract } from './types.mts';

/** Input of `readPacks`. `names` are pack or contract names; an empty list selects every contract. */
type ReadPacksInput = { readonly folder: string; readonly names: readonly string[] };

const MANIFEST_LINE = /^(?<key>name|version) = "(?<value>[^"]*)"$/gmv;
const FENCE = '---';
/** Contract folders are read a few at a time; packs one at a time, in name order. */
const READ_CONCURRENCY = 8;
const PACK_CONCURRENCY = 1;
const ReceiptText = Schema.fromJsonString(Receipt);
const decodeReceipt = Schema.decodeUnknownResult(ReceiptText, { onExcessProperty: 'error' });

type ReadPackInput = { readonly folder: string };

type ReadOptionalTextInput = { readonly path: string };

type ReadPackContractInput = { readonly folder: string; readonly pack: Pack };

type ReadSelectedInput = { readonly names: readonly string[]; readonly pack: Pack };

type AddPackKeyInput = { readonly pack: Pack; readonly text: string };

type ReadManifestInput = { readonly text: string };

/** The `name` and `version` of a `pack.toml`. */
function readManifest({ text }: ReadManifestInput): ReadonlyMap<string, string> {
  const matches = [...text.matchAll(MANIFEST_LINE)];
  const pairs = matches.map((match) => [match.groups?.['key'] ?? '', match.groups?.['value'] ?? ''] as const);

  return new Map(pairs);
}

/** The text of a file, or none when it cannot be read. */
async function readOptionalText({ path }: ReadOptionalTextInput): Promise<Option.Option<string>> {
  async function readText(): Promise<string> {
    return await readFile(path, 'utf-8');
  }

  const read = await settle({ run: readText });

  return Result.getSuccess(read);
}

/** The pack a folder holds, or none when it has no `pack.toml`. */
async function readPack({ folder }: ReadPackInput): Promise<Option.Option<Pack>> {
  const path = join(folder, 'pack.toml');
  const text = await readOptionalText({ path });

  return Option.map(text, (found) => {
    const keys = readManifest({ text: found });

    return { folder, name: keys.get('name') ?? '', version: keys.get('version') ?? '' };
  });
}

/** Input of `readShippedReceipt`: a folder of the packs, as for `readPack`. */
type ReadShippedReceiptInput = ReadPackInput;

/** The receipt a contract folder ships, or none when it ships none. A receipt that does not decode ends the tool. */
async function readShippedReceipt({ folder }: ReadShippedReceiptInput): Promise<Option.Option<Receipt>> {
  const path = join(folder, 'assets/receipt.json');
  const text = await readOptionalText({ path });

  return Option.map(text, (found) => {
    const decoded = decodeReceipt(found);

    return Result.getOrThrow(decoded);
  });
}

/** The document as sync writes it: `pack: <name>@<version>` just before the line that closes the frontmatter. */
function addPackKey({ pack, text }: AddPackKeyInput): string {
  const lines = text.split('\n');
  const close = lines.indexOf(FENCE, 1);
  const stamped = [...lines.slice(0, close), `pack: ${pack.name}@${pack.version}`, ...lines.slice(close)];

  return stamped.join('\n');
}

/** One contract of a pack, parsed as sync writes it. */
async function readPackContract({ folder, pack }: ReadPackContractInput): Promise<PackContract> {
  const path = join(folder, 'CONTRACT.md');
  const shipped = await readFile(path, 'utf-8');
  const document = addPackKey({ pack, text: shipped });
  const parsed = parseContract({ text: document });
  const receipt = await readShippedReceipt({ folder });
  const name = folder.split('/').at(-1) ?? '';

  return { ...parsed, document, folder, name, pack, receipt };
}

/** Input of `listFolders`: a folder of the packs, as for `readPack`. */
type ListFoldersInput = ReadPackInput;

/** The folders directly under a folder, sorted by name. */
async function listFolders({ folder }: ListFoldersInput): Promise<readonly string[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  const names = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);

  return names.toSorted().map((name) => join(folder, name));
}

/** The contracts of one pack that `names` selects: all of them when the pack is named, else the named ones. */
async function readSelected({ names, pack }: ReadSelectedInput): Promise<readonly PackContract[]> {
  const contractsFolder = join(pack.folder, 'contracts');
  const folders = await listFolders({ folder: contractsFolder });
  const isPackNamed = names.length === 0 || names.includes(pack.name);

  const chosen = folders.filter((folder) => {
    const name = folder.split('/').at(-1) ?? '';

    return isPackNamed || names.includes(name);
  });

  async function readOne(folder: string): Promise<PackContract> {
    return await readPackContract({ folder, pack });
  }

  const reading = Effect.forEach(chosen, (folder) => Effect.promise(async () => await readOne(folder)), { concurrency: READ_CONCURRENCY });

  return await Effect.runPromise(reading);
}

/** Reads every pack contract that `names` selects, by pack name, then by contract name. */
export async function readPacks({ folder, names }: ReadPacksInput): Promise<readonly PackContract[]> {
  const folders = await listFolders({ folder });
  const finding = Effect.forEach(folders, (one) => Effect.promise(async () => await readPack({ folder: one })), { concurrency: PACK_CONCURRENCY });
  const found = await Effect.runPromise(finding);
  const packs = found.flatMap((pack) => Option.toArray(pack));
  const selecting = Effect.forEach(packs, (pack) => Effect.promise(async () => await readSelected({ names, pack })), { concurrency: PACK_CONCURRENCY });
  const selected = await Effect.runPromise(selecting);

  return selected.flat();
}
