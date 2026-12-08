/**
 * Build-time generator that reads `workspaces/core/packs/<pack>/{pack.toml,contracts,lib}` and writes
 * `embedded-packs.json` and `embedded-packs.mts` so compiled binaries carry every pack with no runtime disk lookup.
 */
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Option, Result } from 'effect';
import { IO_CONCURRENCY } from './constants.mts';

const PACKS_ROOT = join(import.meta.dirname, '../../packs');
const PAYLOAD_FILE = join(import.meta.dirname, 'embedded-packs.json');
const LOADER_FILE = join(import.meta.dirname, 'embedded-packs.mts');
const SHIPPED_FOLDERS = ['contracts', 'lib'] as const;

type EmbeddedEntry = {
  readonly data: string;
  readonly encoding: 'base64' | 'utf-8';
  readonly path: string;
};

type CollectFolderInput = { readonly folder: string; readonly prefix: string };
type CollectPackInput = { readonly name: string };
type EncodeEntryInput = { readonly bytes: Uint8Array; readonly path: string };
type TargetInput = { readonly target: string };
type ReadOneEntryInput = { readonly disk: string; readonly relative: string };
type SortEntriesInput = { readonly entries: readonly EmbeddedEntry[] };

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });
const UTF8_ENCODER = new TextEncoder();

/** Encode file bytes as UTF-8 when lossless, else base64. */
function encodeEntry({ bytes, path }: EncodeEntryInput): EmbeddedEntry {
  const decoded = Result.try(() => UTF8_DECODER.decode(bytes));

  if (Result.isSuccess(decoded)) {
    const roundTrip = UTF8_ENCODER.encode(decoded.success);
    const left = Buffer.from(roundTrip);
    const right = Buffer.from(bytes);

    if (left.equals(right)) {
      return { data: decoded.success, encoding: 'utf-8', path };
    }
  }

  const encoded = Buffer.from(bytes).toString('base64');

  return { data: encoded, encoding: 'base64', path };
}

/** Map a missing `stat` error to `Option.none()`. */
function readMissingStat(): Option.Option<never> {
  return Option.none();
}

/** Stat `target`, returning `Option.none()` when it does not exist. */
function readStat({ target }: TargetInput): Effect.Effect<Option.Option<Awaited<ReturnType<typeof stat>>>> {
  async function tryStat(): Promise<Awaited<ReturnType<typeof stat>>> {
    return await stat(target);
  }

  const attempt = Effect.tryPromise({ catch: readMissingStat, try: tryStat });

  return Effect.option(attempt);
}

/** Check whether `target` exists and is a regular file. */
function isRegularFile({ target }: TargetInput): Effect.Effect<boolean> {
  const reading = readStat({ target });

  return Effect.map(reading, (found) => Option.isSome(found) && found.value.isFile());
}

/** Check whether `target` exists and is a directory. */
function isFolder({ target }: TargetInput): Effect.Effect<boolean> {
  const reading = readStat({ target });

  return Effect.map(reading, (found) => Option.isSome(found) && found.value.isDirectory());
}

/** Read one file into an embedded entry. */
function readOneEntry({ disk, relative }: ReadOneEntryInput): Effect.Effect<readonly EmbeddedEntry[]> {
  return Effect.promise(async () => {
    const bytes = await readFile(disk);

    return [encodeEntry({ bytes, path: relative })];
  });
}

/** Collect every pack's `pack.toml`, `contracts/`, and `lib/` in sorted path order. */
function collectFolder({ folder, prefix }: CollectFolderInput): Effect.Effect<readonly EmbeddedEntry[]> {
  return Effect.gen(function* () {
    const exists = yield* isFolder({ target: folder });

    if (!exists) {
      return [];
    }

    const found = yield* Effect.promise(async () => await readdir(folder, { withFileTypes: true }));

    const nested = yield* Effect.forEach(
      found,
      (item) => {
        const disk = join(folder, item.name);
        const relative = `${prefix}/${item.name}`;

        if (item.isDirectory()) {
          return collectFolder({ folder: disk, prefix: relative });
        }

        return readOneEntry({ disk, relative });
      },
      { concurrency: IO_CONCURRENCY },
    );

    return nested.flat();
  });
}

/** Collect one pack folder's `pack.toml`, `contracts/`, and `lib/`. */
function collectPack({ name }: CollectPackInput): Effect.Effect<readonly EmbeddedEntry[]> {
  return Effect.gen(function* () {
    const packRoot = join(PACKS_ROOT, name);
    const manifest = join(packRoot, 'pack.toml');
    const hasManifest = yield* isRegularFile({ target: manifest });

    if (!hasManifest) {
      return [];
    }

    const manifestBytes = yield* Effect.promise(async () => await readFile(manifest));
    const head = encodeEntry({ bytes: manifestBytes, path: `${name}/pack.toml` });

    const trees = yield* Effect.forEach(
      SHIPPED_FOLDERS,
      (shipped) => {
        const folder = join(packRoot, shipped);
        const prefix = `${name}/${shipped}`;

        return collectFolder({ folder, prefix });
      },
      { concurrency: IO_CONCURRENCY },
    );

    return [head, ...trees.flat()];
  });
}

/** Sort entries by POSIX path in UTF-16 code-unit order. */
function sortEntries({ entries }: SortEntriesInput): readonly EmbeddedEntry[] {
  const pairs = entries.map((entry) => [entry.path, entry] as const);
  const indexedEntries = new Map(pairs);
  const sortedPaths = [...indexedEntries.keys()].toSorted();

  return sortedPaths.flatMap((key) => {
    const item = indexedEntries.get(key);

    if (item === undefined) {
      return [];
    }

    return [item];
  });
}

/** Collect every pack's `pack.toml`, `contracts/`, and `lib/` in sorted path order. */
function collectEmbeddedEntries(): Effect.Effect<readonly EmbeddedEntry[]> {
  return Effect.gen(function* () {
    const folders = yield* Effect.promise(async () => await readdir(PACKS_ROOT, { withFileTypes: true }));
    const names = folders.filter((folder) => folder.isDirectory()).map((folder) => folder.name);
    const perPack = yield* Effect.forEach(names, (name) => collectPack({ name }), { concurrency: IO_CONCURRENCY });
    const combined = perPack.flat();

    return sortEntries({ entries: combined });
  });
}

const LOADER_LINES = [
  '/** Generated by `build-embedded-packs.mts`. Do not edit by hand. */',
  "import embeddedEntries from './embedded-packs.json' with { type: 'json' };",
  "import type { PackFile } from './types.mts';",
  '',
  'const ENCODER = new TextEncoder();',
  '',
  'type DecodeEntryInput = { readonly data: string; readonly encoding: string; readonly path: string };',
  '',
  '/** Decode one embedded entry back to raw bytes. */',
  'function decodeEntry({ data, encoding, path }: DecodeEntryInput): PackFile {',
  "  if (encoding === 'base64') {",
  "    const raw = Buffer.from(data, 'base64');",
  '    const decoded = new Uint8Array(raw);',
  '',
  '    return { bytes: decoded, path };',
  '  }',
  '',
  '  const encoded = ENCODER.encode(data);',
  '',
  '  return { bytes: encoded, path };',
  '}',
  '',
  '/** Every file of the packs embedded in this build, in sorted path order. */',
  'export function readEmbeddedPackFiles(): readonly PackFile[] {',
  '  return embeddedEntries.map((entry) => decodeEntry(entry));',
  '}',
  '',
] as const;

/** Generate `embedded-packs.json` and `embedded-packs.mts` from `workspaces/core/packs/`. */
async function main(): Promise<void> {
  const collecting = collectEmbeddedEntries();
  const entries = await Effect.runPromise(collecting);
  const payload = `${JSON.stringify(entries)}\n`;
  const loader = LOADER_LINES.join('\n');

  await writeFile(PAYLOAD_FILE, payload, 'utf-8');
  await writeFile(LOADER_FILE, loader, 'utf-8');
}

// oxlint-disable-next-line node/no-top-level-await -- This script is the build-time generator entry point.
await main();
