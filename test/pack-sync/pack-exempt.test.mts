/** Tests for `[[pack.exempt]]` whole-pack and per-contract exemptions. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Catalog } from 'tenet/pack-sync';
import { assertSyncRejects, readDemoFiles, runInProject, syncProject } from './support/index.mts';

/** Read and build the demo pack catalog. */
async function readDemoCatalog(): Promise<Catalog> {
  const files = await readDemoFiles();

  return Catalog.build({ files });
}

async function checkExemptsSingleContractAndWritesUseIntoPackTable(): Promise<void> {
  const catalog = await readDemoCatalog();
  const config = '[pack]\n# preserve this comment\n\n[[pack.exempt]]\npath = "docs/**"\ncontract = "demo-docs"\nreason = "generated docs"\n';

  await runInProject(async (project) => {
    await project.writeText({ relative: 'tenet.toml', text: config });
    await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });
    await project.writeText({ relative: 'docs/guide.md', text: '# Guide\n' });

    const summary = await syncProject({ catalog, project });
    const hasDocs = await project.hasFile('.contracts/demo-docs/CONTRACT.md');
    const updatedConfig = await project.readText('tenet.toml');
    const keepsComment = updatedConfig.startsWith('[pack]\nuse = ["demo@1"]\n# preserve this comment\n');

    assert.deepEqual([summary.config, summary.added, hasDocs, keepsComment], ['updated', ['demo-files'], false, true]);
  });
}

async function checkSkipsPackWhenAllDetectedFilesExempt(): Promise<void> {
  const catalog = await readDemoCatalog();

  await runInProject(async (project) => {
    await project.writeText({ relative: 'tenet.toml', text: '[[pack.exempt]]\npath = "generated/**"\n' });
    await project.writeText({ relative: 'generated/app.demo', text: 'hello\n' });

    const summary = await syncProject({ catalog, project });
    const hasFiles = await project.hasFile('.contracts/demo-files/CONTRACT.md');

    assert.equal(summary.config, 'unchanged');
    assert.deepEqual(summary.added, []);
    assert.equal(hasFiles, false);
  });
}

async function checkRemovesUneditedContractWhenNewlyExempt(): Promise<void> {
  const catalog = await readDemoCatalog();
  const exemptConfig = '[pack]\nuse = ["demo@1"]\n\n[[pack.exempt]]\npath = "src/**"\n';

  await runInProject(async (project) => {
    await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });
    await syncProject({ catalog, project });
    await project.writeText({ relative: 'tenet.toml', text: exemptConfig });

    const after = await syncProject({ catalog, project });
    const hasFilesDir = await project.hasFile('.contracts/demo-files');

    assert.deepEqual([after.removed, hasFilesDir], [[{ name: 'demo-files' }], false]);
  });
}

async function checkUnknownContractInPackExemptFailsBeforeWriting(): Promise<void> {
  const catalog = await readDemoCatalog();
  const config = '[pack]\nuse = ["demo@1"]\n\n[[pack.exempt]]\npath = "docs/**"\ncontract = "no-such-contract"\n';

  await runInProject(async (project) => {
    await project.writeText({ relative: 'tenet.toml', text: config });
    await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });
    await assertSyncRejects({ catalog, match: 'docs/**', project });

    const hasFiles = await project.hasFile('.contracts/demo-files/CONTRACT.md');

    assert.equal(hasFiles, false);
  });
}

void describe('pack.exempt', () => {
  void it('exempts a single contract and inserts use into an existing [pack] table', async () => {
    await checkExemptsSingleContractAndWritesUseIntoPackTable();
  });
  void it('does not choose a pack when all matching files are pack-exempt', async () => {
    await checkSkipsPackWhenAllDetectedFilesExempt();
  });
  void it('removes an unedited pack contract once its files become pack-exempt', async () => {
    await checkRemovesUneditedContractWhenNewlyExempt();
  });
  void it('fails before writing anything when [[pack.exempt]] names an unknown contract', async () => {
    await checkUnknownContractInPackExemptFailsBeforeWriting();
  });
});
