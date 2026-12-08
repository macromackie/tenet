/** Validating one pack contract folder: `CONTRACT.md`, cases, checks, and receipt. */
import { Option, Result, Schema } from 'effect';
import { type Case, CasesFile, Receipt } from '../../protocol/index.mts';
import { buildSyncError } from '../build-sync-error.mts';
import { ASSETS_DIRECTORY, CASES_DIRECTORY, CHECKS_DIRECTORY, CONTRACT_FILE, RECEIPT_FILE } from '../constants.mts';
import type { PackContract } from '../types.mts';
import { decodeUtf8 } from './decode-utf8.mts';
import { type ParsedDocument, parseDocument } from './parse-document.mts';

const RESERVED_SEGMENTS: ReadonlySet<string> = new Set(['', '.', '..']);
const decodeCasesSchema = Schema.decodeUnknownResult(CasesFile, { onExcessProperty: 'error' });
const decodeReceiptSchema = Schema.decodeUnknownResult(Receipt, { onExcessProperty: 'error' });

/** Raw files of one contract folder before validation. */
export type RawContract = {
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly name: string;
  readonly path: string;
};

/** Input of `readPackContract`. */
type ReadPackContractInput = { readonly raw: RawContract };

type ParseJsonInput<Value> = { readonly bytes: Uint8Array; readonly decode: (input: unknown) => Result.Result<Value, unknown>; readonly path: string };
type PathOnlyInput = { readonly path: string };
type ShippedReceiptInput = { readonly bytes: Uint8Array; readonly contractName: string; readonly path: string };
type AssetNameInput = { readonly asset: string };
type SortAssetInput = { readonly bytes: Uint8Array; readonly clauseIds: ReadonlySet<string>; readonly contractName: string; readonly inside: string; readonly path: string };
type SortedEntry = { readonly assetEntry: Option.Option<readonly [string, Uint8Array]>; readonly casesEntry: Option.Option<CasesFile>; readonly receiptEntry: Option.Option<Receipt> };
type CheckCaseInput = { readonly assetKeys: readonly string[]; readonly entry: Case; readonly path: string };
type CheckTreesInput = { readonly assets: ReadonlyMap<string, Uint8Array>; readonly cases: readonly CasesFile[]; readonly folder: string };
type CheckDocInput = { readonly documentPath: string; readonly folderName: string; readonly parsed: ParsedDocument };
type ErrorInput = { readonly error: unknown };
type ParseCasesAssetInput = { readonly asset: string; readonly bytes: Uint8Array; readonly casesId: string; readonly clauseIds: ReadonlySet<string>; readonly path: string };
type ClassifyAssetInput = { readonly asset: string; readonly bytes: Uint8Array; readonly clauseIds: ReadonlySet<string>; readonly contractName: string; readonly path: string };
type VerifyPlainTreeInput = { readonly caseName: string; readonly path: string; readonly tree: string };
type CollectSomeInput<Value> = { readonly items: readonly Option.Option<Value>[] };

/** Format an unknown error into a concise message string. */
function readMessage({ error }: ErrorInput): string {
  if (error instanceof Error) {
    return error.message;
  }

  return 'invalid JSON';
}

/** Parse JSON bytes and decode with an Effect schema, throwing `PackSyncError` on failure. */
function parseSchemaJson<Value>({ bytes, decode, path }: ParseJsonInput<Value>): Value {
  const text = decodeUtf8({ bytes, path });

  const attempt = Result.try(() => {
    const parsed: unknown = JSON.parse(text);

    return decode(parsed);
  });

  if (Result.isFailure(attempt)) {
    const message = `the file is not valid: ${readMessage({ error: attempt.failure })}`;

    throw buildSyncError({ problem: { message, path } });
  }

  if (Result.isFailure(attempt.success)) {
    const message = `the file is not valid: ${readMessage({ error: attempt.success.failure })}`;

    throw buildSyncError({ problem: { message, path } });
  }

  return attempt.success.success;
}

/** Build the error for a file outside the folders a pack contract may hold. */
function buildOutsideError({ path }: PathOnlyInput): ReturnType<typeof buildSyncError> {
  const message = 'a pack contract holds only CONTRACT.md, assets/checks/, assets/cases/ and assets/receipt.json';

  return buildSyncError({ problem: { message, path } });
}

/** Validate a shipped `assets/receipt.json` file. */
function parseShippedReceipt({ bytes, contractName, path }: ShippedReceiptInput): Receipt {
  const receipt = parseSchemaJson({ bytes, decode: decodeReceiptSchema, path });

  if (receipt.contract !== contractName || receipt.pack !== undefined) {
    throw buildSyncError({ problem: { message: 'a shipped receipt names its own contract and has no `pack` entry', path } });
  }

  return receipt;
}

/** Extract the clause id when `asset` is a direct `cases/<id>.json` file. */
function readCasesId({ asset }: AssetNameInput): Option.Option<string> {
  const prefix = `${CASES_DIRECTORY}/`;

  if (!asset.startsWith(prefix) || !asset.endsWith('.json')) {
    return Option.none();
  }

  const inside = asset.slice(prefix.length);

  if (inside.includes('/')) {
    return Option.none();
  }

  const id = inside.slice(0, -'.json'.length);

  return Option.some(id);
}

/** Validate one `cases/<id>.json` file and wrap it as a `SortedEntry`. */
function parseCasesAsset({ asset, bytes, casesId, clauseIds, path }: ParseCasesAssetInput): SortedEntry {
  const parsed = parseSchemaJson({ bytes, decode: decodeCasesSchema, path });

  if (parsed.clause !== casesId || !clauseIds.has(casesId)) {
    const message = `the cases file does not name a clause of the contract as ${JSON.stringify(casesId)}`;

    throw buildSyncError({ problem: { message, path } });
  }

  return { assetEntry: Option.some([asset, bytes] as const), casesEntry: Option.some(parsed), receiptEntry: Option.none() };
}

/** Classify one asset relative to `assets/` into asset bytes, cases, or receipt. */
function classifyAsset({ asset, bytes, clauseIds, contractName, path }: ClassifyAssetInput): SortedEntry {
  if (asset === RECEIPT_FILE) {
    const receipt = parseShippedReceipt({ bytes, contractName, path });

    return { assetEntry: Option.none(), casesEntry: Option.none(), receiptEntry: Option.some(receipt) };
  }

  const casesId = readCasesId({ asset });

  if (Option.isSome(casesId)) {
    return parseCasesAsset({ asset, bytes, casesId: casesId.value, clauseIds, path });
  }

  if (!asset.startsWith(`${CASES_DIRECTORY}/`) && !asset.startsWith(`${CHECKS_DIRECTORY}/`)) {
    throw buildOutsideError({ path });
  }

  return { assetEntry: Option.some([asset, bytes] as const), casesEntry: Option.none(), receiptEntry: Option.none() };
}

/** Classify one file inside a pack contract folder. */
function classifyContractFile({ bytes, clauseIds, contractName, inside, path }: SortAssetInput): SortedEntry {
  if (inside === CONTRACT_FILE) {
    return { assetEntry: Option.none(), casesEntry: Option.none(), receiptEntry: Option.none() };
  }

  const assetPrefix = `${ASSETS_DIRECTORY}/`;

  if (!inside.startsWith(assetPrefix)) {
    throw buildOutsideError({ path });
  }

  const asset = inside.slice(assetPrefix.length);

  return classifyAsset({ asset, bytes, clauseIds, contractName, path });
}

/** Verify `tree` is a plain folder path under `cases/` without reserved segments. */
function verifyPlainTree({ caseName, path, tree }: VerifyPlainTreeInput): void {
  const prefix = `${CASES_DIRECTORY}/`;
  const segments = tree.slice(prefix.length).split('/');
  const isPlain = tree.startsWith(prefix) && segments.every((segment) => !RESERVED_SEGMENTS.has(segment));

  if (!isPlain) {
    const message = `the case ${JSON.stringify(caseName)} names the tree ${JSON.stringify(tree)}, which is not a folder under \`cases/\``;

    throw buildSyncError({ problem: { message, path } });
  }
}

/** Validate that one case is a tree case whose folder is plain under `cases/` and shipped in `assetKeys`. */
function verifyOneCase({ assetKeys, entry, path }: CheckCaseInput): void {
  const { tree } = entry;

  if (tree === undefined || entry.edits !== undefined) {
    const message = `the case ${JSON.stringify(entry.name)} is not a tree case`;

    throw buildSyncError({ problem: { message, path } });
  }

  verifyPlainTree({ caseName: entry.name, path, tree });

  if (!assetKeys.some((key) => key.startsWith(`${tree}/`))) {
    const message = `the case ${JSON.stringify(entry.name)} names the missing tree ${JSON.stringify(tree)}`;

    throw buildSyncError({ problem: { message, path } });
  }
}

/** Validate that every case in `cases` is a tree case whose folder exists in `assets`. */
function verifyTrees({ assets, cases, folder }: CheckTreesInput): void {
  const assetKeys = [...assets.keys()];

  for (const file of cases) {
    const path = `${folder}/${ASSETS_DIRECTORY}/${CASES_DIRECTORY}/${file.clause}.json`;

    for (const entry of file.cases) {
      verifyOneCase({ assetKeys, entry, path });
    }
  }
}

/** Verify parsed document matches folder name, carries no `pack` key, and uses `Pack.` clauses only. */
function verifyPackDocument({ documentPath, folderName, parsed }: CheckDocInput): void {
  if (parsed.name !== folderName) {
    const message = `the contract name ${JSON.stringify(parsed.name)} does not match folder ${JSON.stringify(folderName)}`;

    throw buildSyncError({ problem: { message, path: documentPath } });
  }

  if (Option.isSome(parsed.pack)) {
    throw buildSyncError({ problem: { message: 'a pack contract has no `pack` key; sync writes it', path: documentPath } });
  }

  const badClause = parsed.clauses.find((clause) => clause.source !== 'Pack.');

  if (badClause !== undefined) {
    const message = 'every clause of a pack contract has the source line `Pack.`';

    throw buildSyncError({ problem: { line: badClause.line, message, path: documentPath } });
  }
}

/** Validate the contract document of `raw` and return its text, governs globs, and clause ids. */
function readContractHeader({ raw }: ReadPackContractInput): {
  readonly clauseIds: ReadonlySet<string>;
  readonly document: string;
  readonly governs: readonly string[];
} {
  const documentPath = `${raw.path}/${CONTRACT_FILE}`;
  const bytes = raw.files.get(CONTRACT_FILE);

  if (bytes === undefined) {
    throw buildSyncError({ problem: { message: 'the contract has no CONTRACT.md', path: documentPath } });
  }

  const document = decodeUtf8({ bytes, path: documentPath });
  const parsed = parseDocument({ path: documentPath, text: document });

  verifyPackDocument({ documentPath, folderName: raw.name, parsed });

  const ids = parsed.clauses.map((clause) => clause.id);
  const clauseIds = new Set(ids);

  return { clauseIds, document, governs: parsed.governs };
}

/** Unwrap all `Option.some` values from an array of Options. */
function collectSome<Value>({ items }: CollectSomeInput<Value>): readonly Value[] {
  return items.flatMap((item) => {
    if (Option.isNone(item)) {
      return [];
    }

    return [item.value];
  });
}

/** Validate one raw pack contract folder and split it into document, governs, assets, cases, and receipt. */
export function readPackContract({ raw }: ReadPackContractInput): PackContract {
  const { clauseIds, document, governs } = readContractHeader({ raw });

  const classified = [...raw.files.entries()].map(([inside, bytes]) => {
    const path = `${raw.path}/${inside}`;

    return classifyContractFile({ bytes, clauseIds, contractName: raw.name, inside, path });
  });

  const assetOptions = classified.map((item) => item.assetEntry);
  const assetEntries = collectSome({ items: assetOptions });
  const assets = new Map(assetEntries);
  const caseOptions = classified.map((item) => item.casesEntry);
  const cases = collectSome({ items: caseOptions });
  const receipt = classified.find((item) => Option.isSome(item.receiptEntry))?.receiptEntry ?? Option.none();

  verifyTrees({ assets, cases, folder: raw.path });

  return { assets, cases, document, governs, name: raw.name, receipt };
}
