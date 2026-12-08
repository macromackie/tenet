/** Pack sync configuration, applicability, private mode, and error handling tests. */
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import { Catalog, isPackFollowed, readReceipt } from 'tenet/pack-sync';
import { assertSyncRejects, readDemoFiles, runInProject, syncProject } from './support/index.mts';

/** Read and build the demo pack catalog from fixtures. */
async function readDemoCatalog(): Promise<Catalog> {
  const files = await readDemoFiles();

  return Catalog.build({ files });
}

async function checkCreatesConfigAndFiltersByGoverns(): Promise<void> {
  const catalog = await readDemoCatalog();

  await runInProject(async (project) => {
    await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });

    const summary = await syncProject({ catalog, project });
    const configText = await project.readText('tenet.toml');
    const hasDocs = await project.hasFile('.contracts/demo-docs/CONTRACT.md');
    const hasLib = await project.hasFile('.contracts/demo-files/assets/checks/lib/shared.check');

    assert.deepEqual([summary.config, summary.configured, summary.added], ['created', ['demo@1'], ['demo-files']]);
    assert.deepEqual([configText, hasDocs, hasLib], ['[pack]\nuse = ["demo@1"]\n', false, true]);
  });
}

async function checkWritesNothingWhenNoPackApplies(): Promise<void> {
  const catalog = await readDemoCatalog();

  await runInProject(async (project) => {
    await project.writeText({ relative: 'src/app.ts', text: 'export const x = 1;\n' });

    const summary = await syncProject({ catalog, project });
    const hasConfig = await project.hasFile('tenet.toml');

    assert.equal(summary.config, 'unchanged');
    assert.deepEqual(summary.added, []);
    assert.equal(hasConfig, false);
  });
}

async function checkAppendsPackTableKeepingBytes(): Promise<void> {
  const catalog = await readDemoCatalog();

  await runInProject(async (project) => {
    await project.writeText({ relative: 'tenet.toml', text: '# keep comment\n[[exempt]]\npath = "dist/**"\n' });
    await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });

    const summary = await syncProject({ catalog, project });
    const configText = await project.readText('tenet.toml');

    assert.equal(summary.config, 'updated');
    assert.equal(configText, '# keep comment\n[[exempt]]\npath = "dist/**"\n\n[pack]\nuse = ["demo@1"]\n');
  });
}

async function checkRespectsExistingUseAndEmptyUse(): Promise<void> {
  const catalog = await readDemoCatalog();

  await runInProject(async (project) => {
    await project.writeText({ relative: 'tenet.toml', text: '[pack]\nuse = []\n' });
    await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });

    const emptySummary = await syncProject({ catalog, project });
    const hasFiles = await project.hasFile('.contracts/demo-files/CONTRACT.md');

    assert.equal(emptySummary.config, 'unchanged');
    assert.deepEqual(emptySummary.added, []);
    assert.equal(hasFiles, false);
  });
}

async function checkPrivateSyncLeavesProjectUntouched(): Promise<void> {
  const catalog = await readDemoCatalog();

  await runInProject(async (project) => {
    await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });
    await project.writeText({ relative: 'docs/guide.md', text: '# Guide\n' });

    const privateRoot = join(project.root, '.tenet', 'custom-private');
    const files = await project.listFiles();
    const summary = await catalog.sync({ files, isPrivate: true, privateRoot, root: project.root });
    const hasConfig = await project.hasFile('tenet.toml');
    const hasPublic = await project.hasFile('.contracts/demo-files/CONTRACT.md');
    const hasPrivate = await project.hasFile('.tenet/custom-private/demo-files/CONTRACT.md');

    assert.deepEqual([summary.config, summary.added], ['unchanged', ['demo-docs', 'demo-files']]);
    assert.deepEqual([hasConfig, hasPublic, hasPrivate], [false, false, true]);
  });
}

async function checkStampsPackKeyAndReceiptFollowed(): Promise<void> {
  const catalog = await readDemoCatalog();

  await runInProject(async (project) => {
    await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });
    await syncProject({ catalog, project });

    const document = await project.readText('.contracts/demo-files/CONTRACT.md');
    const receipt = await readReceipt({ directory: '.contracts/demo-files', root: project.root });
    const hasPackKey = document.includes('pack: demo@1\n');
    const hasReceipt = Option.isSome(receipt);

    assert.deepEqual([hasPackKey, hasReceipt], [true, true]);

    if (Option.isSome(receipt)) {
      const followed = isPackFollowed({ document, receipt: receipt.value });

      assert.deepEqual([receipt.value.pack?.name, receipt.value.pack?.version, followed], ['demo', '1', true]);
    }
  });
}

async function checkUnknownPackVersionFailsNamingCarried(): Promise<void> {
  const catalog = await readDemoCatalog();

  await runInProject(async (project) => {
    await project.writeText({ relative: 'tenet.toml', text: '[pack]\nuse = ["demo@99"]\n' });
    await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });
    await assertSyncRejects({ catalog, match: 'demo@1', project });
  });
}

void describe('pack sync', () => {
  void it('creates tenet.toml and syncs only governing contracts with shared lib', async () => {
    await checkCreatesConfigAndFiltersByGoverns();
  });
  void it('writes nothing when no pack applies to project files', async () => {
    await checkWritesNothingWhenNoPackApplies();
  });
  void it('appends [pack] preserving every existing byte of tenet.toml', async () => {
    await checkAppendsPackTableKeepingBytes();
  });
  void it('respects explicit empty use = [] without rewriting tenet.toml', async () => {
    await checkRespectsExistingUseAndEmptyUse();
  });
  void it('places private contracts under privateRoot without touching project files', async () => {
    await checkPrivateSyncLeavesProjectUntouched();
  });
  void it('stamps pack frontmatter and a matching receipt', async () => {
    await checkStampsPackKeyAndReceiptFollowed();
  });
  void it('fails on an unknown pack version and names carried versions', async () => {
    await checkUnknownPackVersionFailsNamingCarried();
  });
});
