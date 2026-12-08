/** Catalog validation and pack detection tests against the demo pack fixture. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Result } from 'effect';
import { Catalog, detectPacks, type PackFile, PackSyncError } from 'tenet/pack-sync';
import { readDemoFiles } from './support/index.mts';

const HEADING_LINE = 9;

type BuildAttemptInput = { readonly files: readonly PackFile[] };

/** Narrow a caught unknown error to `PackSyncError`. */
function mapPackError(error: unknown): PackSyncError {
  assert.ok(error instanceof PackSyncError, 'expected a PackSyncError');

  return error;
}

/** Expect `Catalog.build` to fail with a `PackSyncError` and return it. */
function expectBuildFailure({ files }: BuildAttemptInput): PackSyncError {
  function runBuild(): Catalog {
    return Catalog.build({ files });
  }

  const outcome = Result.try({ catch: mapPackError, try: runBuild });
  const isFailed = Result.isFailure(outcome);

  assert.ok(isFailed, 'expected Catalog.build to fail');

  return outcome.failure;
}

async function checkDemoCatalogLoads(): Promise<void> {
  const files = await readDemoFiles();
  const catalog = Catalog.build({ files });
  const demoMatch = detectPacks({ files: ['src/app.demo'], packs: catalog.packs });
  const tsMatch = detectPacks({ files: ['src/app.ts'], packs: catalog.packs });

  assert.deepEqual(demoMatch, ['demo@1']);
  assert.deepEqual(tsMatch, []);
}

async function checkRefusesStrayFiles(): Promise<void> {
  const readmeFiles = await readDemoFiles({ overrides: { 'demo/README.md': 'stray' } });
  const readmeError = expectBuildFailure({ files: readmeFiles });

  assert.equal(readmeError.problem.path, 'demo/README.md');

  const notesPath = 'demo/contracts/demo-docs/assets/notes.md';
  const notesFiles = await readDemoFiles({ overrides: { [notesPath]: 'stray note' } });
  const notesError = expectBuildFailure({ files: notesFiles });

  assert.equal(notesError.problem.path, notesPath);
}

async function checkRefusesBadClauseSource(): Promise<void> {
  const docPath = 'demo/contracts/demo-docs/CONTRACT.md';
  const badDoc = '---\nname: demo-docs\ndescription: Docs.\ngoverns: "docs/**"\n---\n\n# Demo docs\n\n## Every doc has a title.\n\nProject.\n';
  const files = await readDemoFiles({ overrides: { [docPath]: badDoc } });
  const error = expectBuildFailure({ files });

  assert.equal(error.problem.path, docPath);
  assert.equal(error.problem.line, HEADING_LINE);
}

async function checkRefusesStampedPackKey(): Promise<void> {
  const docPath = 'demo/contracts/demo-docs/CONTRACT.md';
  const stampedDoc = '---\nname: demo-docs\ndescription: Docs.\ngoverns: "docs/**"\npack: demo@1\n---\n\n# Demo docs\n\n## Every doc has a title.\n\nPack.\n';
  const files = await readDemoFiles({ overrides: { [docPath]: stampedDoc } });
  const error = expectBuildFailure({ files });

  assert.equal(error.problem.path, docPath);
}

async function checkRefusesBadCases(): Promise<void> {
  const unknownClausePath = 'demo/contracts/demo-docs/assets/cases/not-a-clause.json';
  const unknownFiles = await readDemoFiles({ overrides: { [unknownClausePath]: '{"cases":[]}' } });
  const unknownError = expectBuildFailure({ files: unknownFiles });

  assert.equal(unknownError.problem.path, unknownClausePath);

  const casesPath = 'demo/contracts/demo-files/assets/cases/every-demo-file-ends-with-a-newline.json';
  const escapeJson = '{"cases":[{"tree":"checks/../cases/x","expect":"holds"}]}';
  const escapeFiles = await readDemoFiles({ overrides: { [casesPath]: escapeJson } });
  const escapeError = expectBuildFailure({ files: escapeFiles });

  assert.equal(escapeError.problem.path, casesPath);
}

async function checkRefusesBadManifest(): Promise<void> {
  const badVersion = 'description = "d"\ndetect = ["**/*.demo"]\nname = "demo"\nversion = "1.2"\n';
  const versionFiles = await readDemoFiles({ overrides: { 'demo/pack.toml': badVersion } });
  const versionError = expectBuildFailure({ files: versionFiles });

  assert.equal(versionError.problem.path, 'demo/pack.toml');

  const extraKey = 'color = "blue"\ndescription = "d"\ndetect = ["**/*.demo"]\nname = "demo"\nversion = "1"\n';
  const keyFiles = await readDemoFiles({ overrides: { 'demo/pack.toml': extraKey } });
  const keyError = expectBuildFailure({ files: keyFiles });

  assert.equal(keyError.problem.path, 'demo/pack.toml');
}

async function checkRefusesOwnContractLib(): Promise<void> {
  const ownLibPath = 'demo/contracts/demo-docs/assets/checks/lib/local.check';
  const files = await readDemoFiles({ overrides: { [ownLibPath]: 'own' } });
  const error = expectBuildFailure({ files });

  assert.equal(error.problem.path, ownLibPath);
}

void describe('pack catalog', () => {
  void it('loads the demo pack and detects matching files', async () => {
    await checkDemoCatalogLoads();
  });
  void it('refuses stray files outside the pack layout', async () => {
    await checkRefusesStrayFiles();
  });
  void it('refuses clauses whose source is not Pack.', async () => {
    await checkRefusesBadClauseSource();
  });
  void it('refuses pack contracts that already carry a pack: key', async () => {
    await checkRefusesStampedPackKey();
  });
  void it('refuses cases that name unknown clauses or escape assets/cases', async () => {
    await checkRefusesBadCases();
  });
  void it('refuses invalid manifest versions and unknown keys', async () => {
    await checkRefusesBadManifest();
  });
  void it('refuses a contract carrying its own checks/lib when the pack shares lib/', async () => {
    await checkRefusesOwnContractLib();
  });
});
