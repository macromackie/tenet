/** Pack ownership, hand-edit preservation, collision protection, and retirement tests. */
import { strict as assert } from 'node:assert';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Catalog } from 'tenet/pack-sync';
import { readDemoFiles, runInProject, syncProject, type TestProject } from './support/index.mts';

type SeedInput = { readonly catalog: Catalog; readonly project: TestProject };

/** Seed one synced `demo-files` contract plus stray check, notes, and questions. */
async function seedWithProjectAssets({ catalog, project }: SeedInput): Promise<void> {
  await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });
  await syncProject({ catalog, project });
  await project.writeText({ relative: '.contracts/demo-files/assets/checks/stray.check', text: 'stray' });
  await project.writeText({ relative: '.contracts/demo-files/assets/notes.md', text: 'team note\n' });
  await project.writeText({ relative: '.contracts/demo-files/assets/questions.json', text: '{"items":[]}\n' });
}

async function checkReplacesShippedAssetsAndIsIdempotent(): Promise<void> {
  const files = await readDemoFiles();
  const catalog = Catalog.build({ files });

  await runInProject(async (project) => {
    await seedWithProjectAssets({ catalog, project });

    const second = await syncProject({ catalog, project });
    const third = await syncProject({ catalog, project });
    const hasStray = await project.hasFile('.contracts/demo-files/assets/checks/stray.check');
    const notes = await project.readText('.contracts/demo-files/assets/notes.md');
    const questions = await project.readText('.contracts/demo-files/assets/questions.json');

    assert.deepEqual([second.updated, third.updated, hasStray], [['demo-files'], [], false]);
    assert.deepEqual([notes, questions], ['team note\n', '{"items":[]}\n']);
  });
}

/** Hand-edit the synced `demo-files` contract and add a custom check. */
async function editDemoFilesContract({ catalog, project }: SeedInput): Promise<string> {
  await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });
  await syncProject({ catalog, project });

  const original = await project.readText('.contracts/demo-files/CONTRACT.md');
  const edited = `${original}\n<!-- local edit -->\n`;

  await project.writeText({ relative: '.contracts/demo-files/CONTRACT.md', text: edited });
  await project.writeText({ relative: '.contracts/demo-files/assets/checks/custom.check', text: 'keep me' });

  return edited;
}

async function checkPreservesHandEditedContract(): Promise<void> {
  const files = await readDemoFiles();
  const catalog = Catalog.build({ files });

  await runInProject(async (project) => {
    const edited = await editDemoFilesContract({ catalog, project });
    const updatedSummary = await syncProject({ catalog, project });
    const afterUpdate = await project.readText('.contracts/demo-files/CONTRACT.md');
    const hasCustom = await project.hasFile('.contracts/demo-files/assets/checks/custom.check');

    assert.deepEqual([updatedSummary.kept, afterUpdate, hasCustom], [['demo-files'], edited, true]);

    const demoDisk = join(project.root, 'src', 'app.demo');

    await rm(demoDisk);

    const retiredSummary = await syncProject({ catalog, project });

    assert.deepEqual([retiredSummary.kept, retiredSummary.removed], [['demo-files'], []]);
  });
}

async function checkNeverOverwritesProjectContract(): Promise<void> {
  const files = await readDemoFiles();
  const catalog = Catalog.build({ files });

  await runInProject(async (project) => {
    await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });
    await project.writeText({ relative: '.contracts/demo-files/CONTRACT.md', text: 'not valid frontmatter' });

    const summary = await syncProject({ catalog, project });
    const after = await project.readText('.contracts/demo-files/CONTRACT.md');

    assert.deepEqual(summary.kept, ['demo-files']);
    assert.equal(after, 'not valid frontmatter');
  });
}

async function checkProtectsSubfolderProjectContractWithSameName(): Promise<void> {
  const files = await readDemoFiles();
  const catalog = Catalog.build({ files });

  await runInProject(async (project) => {
    const localDoc = '---\nname: demo-files\ndescription: Local owner.\ngoverns: "**/*.demo"\n---\n\n# Local\n';

    await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });
    await project.writeText({ relative: 'packages/app/.contracts/demo-files/CONTRACT.md', text: localDoc });

    const summary = await syncProject({ catalog, project });
    const hasRootCopy = await project.hasFile('.contracts/demo-files/CONTRACT.md');

    assert.deepEqual(summary.kept, ['demo-files']);
    assert.equal(hasRootCopy, false);
  });
}

/** Sync both demo contracts, write non-empty and blank notes, then remove governed files. */
async function prepareStaleContractsWithNotes({ catalog, project }: SeedInput): Promise<void> {
  await project.writeText({ relative: 'src/app.demo', text: 'hello\n' });
  await project.writeText({ relative: 'docs/guide.md', text: '# Guide\n' });
  await syncProject({ catalog, project });
  await project.writeText({ relative: '.contracts/demo-files/assets/notes.md', text: 'keep this note\n' });
  await project.writeText({ relative: '.contracts/demo-docs/assets/notes.md', text: '   \n\t\n' });

  const demoDisk = join(project.root, 'src', 'app.demo');
  const guideDisk = join(project.root, 'docs', 'guide.md');

  await rm(demoDisk);
  await rm(guideDisk);
}

async function checkRemovesStaleUneditedAndHandlesNotes(): Promise<void> {
  const files = await readDemoFiles();
  const catalog = Catalog.build({ files });

  await runInProject(async (project) => {
    await prepareStaleContractsWithNotes({ catalog, project });

    const summary = await syncProject({ catalog, project });
    const hasDocsDir = await project.hasFile('.contracts/demo-docs');
    const hasFilesDoc = await project.hasFile('.contracts/demo-files/CONTRACT.md');
    const keptNotes = await project.readText('.contracts/demo-files/assets/notes.md');

    assert.deepEqual(summary.removed, [{ name: 'demo-docs' }, { name: 'demo-files', notes: '.contracts/demo-files' }]);
    assert.equal(hasDocsDir, false);
    assert.equal(hasFilesDoc, false);
    assert.equal(keptNotes, 'keep this note\n');
  });
}

void describe('pack ownership', () => {
  void it('replaces shipped files, deletes stray checks, and never touches notes or questions', async () => {
    await checkReplacesShippedAssetsAndIsIdempotent();
  });
  void it('preserves hand-edited CONTRACT.md across updates and retirement', async () => {
    await checkPreservesHandEditedContract();
  });
  void it('never overwrites an existing unparsable CONTRACT.md in the target folder', async () => {
    await checkNeverOverwritesProjectContract();
  });
  void it('never shadows an existing project contract with the same name in a subfolder', async () => {
    await checkProtectsSubfolderProjectContractWithSameName();
  });
  void it('removes stale unedited contracts while keeping non-empty notes and dropping blank notes', async () => {
    await checkRemovesStaleUneditedAndHandlesNotes();
  });
});
