/** Tests against the build-time embedded shipped packs (`typescript@1`, `python@1`, `rust@1`). */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Option } from 'effect';
import { Catalog, detectPacks, isPackFollowed, readReceipt } from 'tenet/pack-sync';
import { runInProject, syncProject, type TestProject } from './support/index.mts';

const TS_LIB_URL = new URL('../../packs/typescript/lib/index.mjs', import.meta.url);
const TS_LIB_INDEX = fileURLToPath(TS_LIB_URL);

type VerifyContractInput = { readonly contractName: string; readonly expectedLib: string; readonly project: TestProject };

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
});
