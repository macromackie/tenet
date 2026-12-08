/** Reading and validating one pack folder: `pack.toml`, shared `lib/`, and `contracts/`. */
import { listGovernsProblems } from '../../protocol/index.mts';
import { buildSyncError } from '../build-sync-error.mts';
import { CHECKS_DIRECTORY, MANIFEST_FILE, MAX_NAME_LENGTH, NAME_PATTERN, NOT_FOUND } from '../constants.mts';
import type { Pack, PackFile } from '../types.mts';
import { decodeUtf8 } from './decode-utf8.mts';
import { joinTomlArray } from './join-toml-array.mts';
import { parseTomlStringArray } from './parse-toml-array.mts';
import { parseTomlString } from './parse-toml-string.mts';
import { type RawContract, readPackContract } from './read-pack-contract.mts';
import { stripTomlComment } from './strip-toml-comment.mts';

const CONTRACTS_FOLDER = 'contracts';
const LIB_FOLDER = 'lib';
const LIB_COPY = `assets/${CHECKS_DIRECTORY}/lib`;
const MAJOR_VERSION = /^[0-9]+$/v;
const ALLOWED_MANIFEST_KEYS: ReadonlySet<string> = new Set(['description', 'detect', 'name', 'version']);

/** Input of `readPack`. */
type ReadPackInput = { readonly files: readonly PackFile[]; readonly folder: string };

type Manifest = { readonly description: string; readonly detect: readonly string[]; readonly name: string; readonly version: string };
type ParseManifestInput = { readonly path: string; readonly text: string };
type ParseLineInput = { readonly cleaned: string; readonly path: string };
type StepManifestInput = { readonly index: number; readonly lines: readonly string[]; readonly path: string };
type RequireFieldInput = { readonly fields: ReadonlyMap<string, string>; readonly key: string; readonly path: string };
type VerifyDetectInput = { readonly detect: readonly string[]; readonly path: string };
type VerifyManifestInput = { readonly folder: string; readonly manifest: Manifest; readonly path: string };
type VerifyNoOwnLibInput = { readonly contractFiles: ReadonlyMap<string, Uint8Array>; readonly folder: string; readonly name: string };
type CopySharedInput = { readonly contractFiles: ReadonlyMap<string, Uint8Array>; readonly libFiles: ReadonlyMap<string, Uint8Array> };
type MergeLibInput = { readonly contractFiles: ReadonlyMap<string, Uint8Array>; readonly folder: string; readonly libFiles: ReadonlyMap<string, Uint8Array>; readonly name: string };
type SplitPathInput = { readonly filePath: string; readonly prefix: string };
type GroupFilesInput = { readonly contractFiles: readonly PackFile[]; readonly prefix: string };
type GroupInput = { readonly files: readonly PackFile[]; readonly folder: string; readonly manifestPath: string };

/** Parse one `key = value` header line in `pack.toml`, validating the key name. */
function parseManifestLine({ cleaned, path }: ParseLineInput): { readonly key: string; readonly value: string } {
  const eq = cleaned.indexOf('=');

  if (eq === NOT_FOUND) {
    const message = `unexpected line in pack.toml: ${JSON.stringify(cleaned)}`;

    throw buildSyncError({ problem: { message, path } });
  }

  const key = cleaned.slice(0, eq).trim();

  if (!ALLOWED_MANIFEST_KEYS.has(key)) {
    const message = `unknown field ${JSON.stringify(key)} in pack.toml`;

    throw buildSyncError({ problem: { message, path } });
  }

  return { key, value: cleaned.slice(eq + 1).trim() };
}

/** Read one manifest line starting at `index`, returning the parsed entry (when non-empty) and next index. */
function readManifestStep({ index, lines, path }: StepManifestInput): { readonly entry?: readonly [string, string]; readonly nextIndex: number } {
  const cleaned = stripTomlComment({ line: lines[index] ?? '' }).trim();

  if (cleaned.length === 0) {
    return { nextIndex: index + 1 };
  }

  const parsed = parseManifestLine({ cleaned, path });
  const joined = joinTomlArray({ initial: parsed.value, lines, start: index + 1 });

  return { entry: [parsed.key, joined.value] as const, nextIndex: joined.nextIndex };
}

/** Read all key = value pairs from `pack.toml`, joining multi-line array values. */
function readManifestFields({ path, text }: ParseManifestInput): ReadonlyMap<string, string> {
  const lines = text.split('\n');
  const fields = new Map<string, string>();
  let index = 0;

  while (index < lines.length) {
    const step = readManifestStep({ index, lines, path });

    if (step.entry !== undefined) {
      fields.set(step.entry[0], step.entry[1]);
    }

    index = step.nextIndex;
  }

  return fields;
}

/** Read one required field from `fields`, throwing when absent. */
function readRequiredField({ fields, key, path }: RequireFieldInput): string {
  const value = fields.get(key);

  if (value === undefined) {
    const message = `pack.toml is missing required field ${JSON.stringify(key)}`;

    throw buildSyncError({ problem: { message, path } });
  }

  return value;
}

/** Parse `pack.toml`, rejecting unknown fields or missing required fields. */
function parseManifest({ path, text }: ParseManifestInput): Manifest {
  const fields = readManifestFields({ path, text });
  const nameRaw = readRequiredField({ fields, key: 'name', path });
  const versionRaw = readRequiredField({ fields, key: 'version', path });
  const descriptionRaw = readRequiredField({ fields, key: 'description', path });
  const detectRaw = readRequiredField({ fields, key: 'detect', path });

  return {
    description: parseTomlString({ path, raw: descriptionRaw }),
    detect: parseTomlStringArray({ path, raw: detectRaw }),
    name: parseTomlString({ path, raw: nameRaw }),
    version: parseTomlString({ path, raw: versionRaw }),
  };
}

/** Validate `detect` globs in `pack.toml`. */
function verifyDetectGlobs({ detect, path }: VerifyDetectInput): void {
  const problems = listGovernsProblems({ governs: detect });

  if (problems.length > 0) {
    throw buildSyncError({ problem: { message: `\`detect\`: ${problems[0] ?? 'invalid glob'}`, path } });
  }
}

/** Validate manifest name, major version, description, and `detect` globs. */
function verifyManifest({ folder, manifest, path }: VerifyManifestInput): void {
  const isValidName = manifest.name.length <= MAX_NAME_LENGTH && NAME_PATTERN.test(manifest.name);

  if (manifest.name !== folder || !isValidName) {
    const message = `the pack name ${JSON.stringify(manifest.name)} is not the lower-case kebab name of its folder ${JSON.stringify(folder)}`;

    throw buildSyncError({ problem: { message, path } });
  }

  if (!MAJOR_VERSION.test(manifest.version)) {
    const message = `the version ${JSON.stringify(manifest.version)} is not a major version number`;

    throw buildSyncError({ problem: { message, path } });
  }

  if (manifest.description.trim().length === 0 || manifest.description.includes('\n')) {
    throw buildSyncError({ problem: { message: 'the description is not one line of text', path } });
  }

  verifyDetectGlobs({ detect: manifest.detect, path });
}

/** Refuse a contract that carries its own copy of `assets/checks/lib/` when the pack shares `lib/`. */
function verifyNoOwnLib({ contractFiles, folder, name }: VerifyNoOwnLibInput): void {
  const copyPrefix = `${LIB_COPY}/`;
  const own = [...contractFiles.keys()].find((inside) => inside.startsWith(copyPrefix));

  if (own !== undefined) {
    const libPrefix = `${folder}/${LIB_FOLDER}/`;
    const message = `the pack shares ${JSON.stringify(libPrefix)}, so a contract carries no copy of its own`;

    throw buildSyncError({ problem: { message, path: `${folder}/${CONTRACTS_FOLDER}/${name}/${own}` } });
  }
}

/** Build `assets/checks/lib/` entries copied from `libFiles`. */
function copySharedEntries({ contractFiles, libFiles }: CopySharedInput): ReadonlyMap<string, Uint8Array> {
  const copyPrefix = `${LIB_COPY}/`;
  const mergedFiles = new Map(contractFiles);

  for (const [helper, bytes] of libFiles.entries()) {
    mergedFiles.set(`${copyPrefix}${helper}`, bytes);
  }

  return mergedFiles;
}

/** Return `contractFiles` merged with `libFiles` under `assets/checks/lib/` when the contract has checks. */
function mergeSharedLib({ contractFiles, folder, libFiles, name }: MergeLibInput): ReadonlyMap<string, Uint8Array> {
  if (libFiles.size === 0) {
    return contractFiles;
  }

  verifyNoOwnLib({ contractFiles, folder, name });

  const hasChecks = [...contractFiles.keys()].some((inside) => inside.startsWith(`assets/${CHECKS_DIRECTORY}/`));

  if (!hasChecks) {
    return contractFiles;
  }

  return copySharedEntries({ contractFiles, libFiles });
}

/** Split `<folder>/contracts/<name>/<inside>` into `(name, inside)`, throwing on invalid paths. */
function splitContractPath({ filePath, prefix }: SplitPathInput): { readonly inside: string; readonly name: string } {
  if (!filePath.startsWith(prefix)) {
    throw buildSyncError({ problem: { message: 'a pack holds only pack.toml, lib/ and contract folders under contracts/', path: filePath } });
  }

  const rest = filePath.slice(prefix.length);
  const slash = rest.indexOf('/');

  if (slash === NOT_FOUND) {
    throw buildSyncError({ problem: { message: 'a pack holds only pack.toml, lib/ and contract folders under contracts/', path: filePath } });
  }

  return { inside: rest.slice(slash + 1), name: rest.slice(0, slash) };
}

/** Build per-contract maps from all files under `<folder>/contracts/`. */
function groupContractFiles({ contractFiles, prefix }: GroupFilesInput): ReadonlyMap<string, ReadonlyMap<string, Uint8Array>> {
  const contractBuckets = new Map<string, Map<string, Uint8Array>>();

  for (const file of contractFiles) {
    const { inside, name } = splitContractPath({ filePath: file.path, prefix });
    const bucket = contractBuckets.get(name) ?? new Map<string, Uint8Array>();

    bucket.set(inside, file.bytes);
    contractBuckets.set(name, bucket);
  }

  return contractBuckets;
}

/** Partition pack files into `libFiles` and per-contract file maps. */
function splitPackFiles({ files, folder, manifestPath }: GroupInput): {
  readonly contractBuckets: ReadonlyMap<string, ReadonlyMap<string, Uint8Array>>;
  readonly libFiles: ReadonlyMap<string, Uint8Array>;
} {
  const prefix = `${folder}/${CONTRACTS_FOLDER}/`;
  const libPrefix = `${folder}/${LIB_FOLDER}/`;
  const nonManifest = files.filter((file) => file.path !== manifestPath);
  const libOnly = nonManifest.filter((file) => file.path.startsWith(libPrefix));
  const libEntries = libOnly.map((file) => [file.path.slice(libPrefix.length), file.bytes] as const);
  const contractFiles = nonManifest.filter((file) => !file.path.startsWith(libPrefix));
  const contractBuckets = groupContractFiles({ contractFiles, prefix });

  return { contractBuckets, libFiles: new Map(libEntries) };
}

/** Group a pack's files into contract folders, merging shared `lib/` into contracts with checks. */
function groupContracts({ files, folder, manifestPath }: GroupInput): readonly RawContract[] {
  const prefix = `${folder}/${CONTRACTS_FOLDER}/`;
  const { contractBuckets, libFiles } = splitPackFiles({ files, folder, manifestPath });

  return [...contractBuckets.keys()].toSorted().flatMap((name) => {
    const rawFiles = contractBuckets.get(name);

    if (rawFiles === undefined) {
      return [];
    }

    const merged = mergeSharedLib({ contractFiles: rawFiles, folder, libFiles, name });

    return [{ files: merged, name, path: `${prefix}${name}` }];
  });
}

/** Read and validate one pack from its files whose paths start with `<folder>/`. */
export function readPack({ files, folder }: ReadPackInput): Pack {
  const manifestPath = `${folder}/${MANIFEST_FILE}`;
  const manifestFile = files.find((file) => file.path === manifestPath);

  if (manifestFile === undefined) {
    throw buildSyncError({ problem: { message: 'the pack has no pack.toml', path: manifestPath } });
  }

  const text = decodeUtf8({ bytes: manifestFile.bytes, path: manifestFile.path });
  const manifest = parseManifest({ path: manifestPath, text });

  verifyManifest({ folder, manifest, path: manifestPath });

  const rawContracts = groupContracts({ files, folder, manifestPath });
  const contracts = rawContracts.map((raw) => readPackContract({ raw }));

  return { contracts, detect: manifest.detect, name: manifest.name, version: manifest.version };
}
