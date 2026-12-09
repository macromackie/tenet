/** Tests against the build-time embedded shipped packs (`typescript@1`, `python@1`, `rust@1`). */
import { strict as assert } from 'node:assert';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Effect, Option } from 'effect';
import { Catalog, detectPacks, isPackFollowed, readEmbeddedPackFiles, readReceipt } from 'tenet/pack-sync';
import { runInProject, syncProject, type TestProject } from './support/index.mts';

const PACKS_URL = new URL('../../packs', import.meta.url);
const PACKS_DIR = fileURLToPath(PACKS_URL);
const TS_LIB_INDEX = join(PACKS_DIR, 'typescript/lib/index.mjs');
const PACK_FOLDERS = ['contracts', 'lib'] as const;
const IO_CONCURRENCY = 32;

type VerifyContractInput = { readonly contractName: string; readonly expectedLib: string; readonly project: TestProject };
type ListSubtreeInput = { readonly folder: string; readonly prefix: string };
type CollectDiskPackInput = { readonly packName: string };
type CompareEntryInput = { readonly bytes: Uint8Array; readonly path: string };

function checkEmbeddedCatalogLoadsAllShippedPacks(): void {
  const catalog = Catalog.readEmbedded();
  const tsDetected = detectPacks({ files: ['src/app.ts'], packs: catalog.packs });
  const pyDetected = detectPacks({ files: ['src/app.py'], packs: catalog.packs });
  const rsDetected = detectPacks({ files: ['src/lib.rs'], packs: catalog.packs });
  const multiDetected = detectPacks({ files: ['src/app.ts', 'src/lib.rs'], packs: catalog.packs });

  assert.deepEqual(tsDetected, ['typescript@1']);
  assert.deepEqual(pyDetected, ['python@1']);
  assert.deepEqual(rsDetected, ['rust@1']);
  assert.deepEqual(multiDetected, ['rust@1', 'typescript@1']);
}

function checkTypescriptDetectionKinds(): void {
  const catalog = Catalog.readEmbedded();
  const sources = ['src/app.tsx', 'src/mod.mts', 'src/mod.cts'];

  for (const file of sources) {
    const detected = detectPacks({ files: [file], packs: catalog.packs });

    assert.deepEqual(detected, ['typescript@1']);
  }

  const ignored = detectPacks({
    files: ['types/index.d.ts', 'types/a.d.mts', 'types/b.d.cts', 'tsconfig.json'],
    packs: catalog.packs,
  });

  assert.deepEqual(ignored, []);
}

/** Verify one synced TypeScript contract has matching `lib/index.mjs` and followed receipt. */
async function verifySyncedTypescriptContract({ contractName, expectedLib, project }: VerifyContractInput): Promise<void> {
  const dir = `.contracts/${contractName}`;
  const syncedLib = await project.readText(`${dir}/assets/checks/lib/index.mjs`);
  const document = await project.readText(`${dir}/CONTRACT.md`);
  const receipt = await readReceipt({ directory: dir, root: project.root });
  const hasReceipt = Option.isSome(receipt);

  assert.equal(syncedLib, expectedLib);
  assert.ok(hasReceipt);

  if (Option.isSome(receipt)) {
    const followed = isPackFollowed({ document, receipt: receipt.value });

    assert.equal(followed, true);
  }
}

async function checkShippedTypescriptSyncCopiesLibAndReceipt(): Promise<void> {
  const catalog = Catalog.readEmbedded();
  const expectedLib = await readFile(TS_LIB_INDEX, 'utf-8');

  await runInProject(async (project) => {
    await project.writeText({ relative: 'src/app.ts', text: 'export const answer = 42;\n' });

    const summary = await syncProject({ catalog, project });
    const contractName = summary.added[0] ?? '';

    assert.ok(summary.added.length > 0);
    assert.equal(summary.config, 'created');
    assert.deepEqual(summary.configured, ['typescript@1']);

    await verifySyncedTypescriptContract({ contractName, expectedLib, project });
  });
}

async function hasPath(target: string): Promise<boolean> {
  const attempt = Effect.tryPromise(async () => await stat(target));
  const settled = Effect.option(attempt);
  const found = await Effect.runPromise(settled);

  return Option.isSome(found);
}

async function listSubtreePaths({ folder, prefix }: ListSubtreeInput): Promise<readonly string[]> {
  if (!(await hasPath(folder))) {
    return [];
  }

  const entries = await readdir(folder, { recursive: true, withFileTypes: true });

  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => {
      const full = join(entry.parentPath, entry.name);
      const local = relative(folder, full).split(sep).join('/');

      return `${prefix}/${local}`;
    });
}

async function collectDiskPackPaths({ packName }: CollectDiskPackInput): Promise<readonly string[]> {
  const packRoot = join(PACKS_DIR, packName);
  const manifest = join(packRoot, 'pack.toml');

  if (!(await hasPath(manifest))) {
    return [];
  }

  const listing = Effect.forEach(
    PACK_FOLDERS,
    (folder) => {
      const folderPath = join(packRoot, folder);

      return Effect.promise(async () => await listSubtreePaths({ folder: folderPath, prefix: `${packName}/${folder}` }));
    },
    { concurrency: IO_CONCURRENCY },
  );

  const nested = await Effect.runPromise(listing);

  return [`${packName}/pack.toml`, ...nested.flat()];
}

async function listAllDiskPackPaths(): Promise<readonly string[]> {
  const top = await readdir(PACKS_DIR, { withFileTypes: true });
  const directories = top.filter((entry) => entry.isDirectory()).map((entry) => entry.name);

  const collecting = Effect.forEach(
    directories,
    (packName) => Effect.promise(async () => await collectDiskPackPaths({ packName })),
    { concurrency: IO_CONCURRENCY },
  );

  const perPack = await Effect.runPromise(collecting);

  return perPack.flat().toSorted();
}

async function checkEmbeddedEntryMatchesDisk({ bytes, path }: CompareEntryInput): Promise<readonly string[]> {
  const diskPath = join(PACKS_DIR, path);
  const disk = await readFile(diskPath);
  const embedded = Buffer.from(bytes);

  if (disk.equals(embedded)) {
    return [];
  }

  return [path];
}

async function checkEmbeddedPacksMatchDisk(): Promise<void> {
  const embedded = readEmbeddedPackFiles();
  const embeddedPaths = embedded.map((entry) => entry.path);
  const diskPaths = await listAllDiskPackPaths();

  assert.deepEqual(embeddedPaths, diskPaths, 'embedded-packs.json paths drifted from packs/; run `bun run build:packs`');

  const comparing = Effect.forEach(
    embedded,
    (entry) => Effect.promise(async () => await checkEmbeddedEntryMatchesDisk(entry)),
    { concurrency: IO_CONCURRENCY },
  );

  const results = await Effect.runPromise(comparing);
  const mismatches = results.flat();

  assert.deepEqual(mismatches, [], 'embedded-packs.json content drifted from packs/; run `bun run build:packs`');
}

void describe('shipped embedded packs', () => {
  void it('embeds typescript@1, python@1, and rust@1 cleanly', () => {
    checkEmbeddedCatalogLoadsAllShippedPacks();
  });
  void it('detects typescript@1 on source files only, excluding .d.ts and tsconfig.json', () => {
    checkTypescriptDetectionKinds();
  });
  void it('syncs typescript@1 with byte-identical lib files and followed receipts', async () => {
    await checkShippedTypescriptSyncCopiesLibAndReceipt();
  });
  void it('keeps embedded-packs.json byte-for-byte fresh against packs/', async () => {
    await checkEmbeddedPacksMatchDisk();
  });
});
