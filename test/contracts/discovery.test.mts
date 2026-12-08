/** Tests for project discovery, `.gitignore` walking, exemptions, pack exemptions, private contracts, and `StateDirectory`. */
import { strict as assert } from 'node:assert';
import { readFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Option, Result } from 'effect';
import {
  buildContractDirectory,
  buildPrivateContractPath,
  buildVerdictsPath,
  type CompiledExemptions,
  compileExemptions,
  CONTRACT_FILE,
  listProjectFiles,
  parseConfig,
  prepareStateDirectory,
  readProjectContracts,
  resolveStateDirectory,
} from 'tenet/contracts';
import { makeProject } from '../sandbox/index.mts';
import { buildSampleDocument } from './support/index.mts';

const EXEMPTIONS_TOML = `[[exempt]]
path = "vendor/**"
reason = "v"

[[pack.exempt]]
path = "docs/**"
contract = "style"
reason = "d"
`;

async function checkListFilesHonorsIgnoreAndSkipsInternalDirs(context: TestContext): Promise<void> {
  const root = await makeProject({
    context,
    files: {
      '.git/HEAD': 'ref: refs/heads/main\n',
      '.git/info/exclude': 'excluded.log\n',
      '.gitignore': '*.tmp\nignored-dir/\n!kept.tmp\n',
      '.tenet/cache.json': '{}',
      'excluded.log': 'x',
      'ignored-dir/a.txt': 'x',
      'kept.tmp': 'ok',
      'nested-repo/.git/HEAD': 'ref\n',
      'nested-repo/file.ts': 'x',
      'skip.tmp': 'x',
      'src/app.ts': 'export const a = 1;\n',
    },
  });

  const noOverride = Option.none<string>();
  const state = resolveStateDirectory({ configured: noOverride, root });
  const listed = await listProjectFiles({ root, statePath: state.path });
  const files = Result.getOrThrow(listed);
  const kept = ['src/app.ts', 'kept.tmp'].every((item) => files.includes(item));

  const skipped = ['skip.tmp', 'excluded.log', 'ignored-dir/a.txt', '.tenet/cache.json', 'nested-repo/file.ts'].some(
    (item) => files.includes(item),
  );

  assert.deepEqual([kept, skipped], [true, false]);
}

async function createDiscoveryFixtureProject(context: TestContext): Promise<string> {
  const packDoc = buildSampleDocument({
    frontmatter: 'name: style\ndescription: Pack contract.\ngoverns: "**"\npack: core-pack@1.0',
  });

  const dupDoc = buildSampleDocument({ frontmatter: 'name: refunds\ndescription: Duplicate.\ngoverns: "**"' });
  const sampleDoc = buildSampleDocument({});

  const root = await makeProject({
    context,
    files: {
      '.contracts/broken/CONTRACT.md': '---\nname: broken\n---\n',
      '.contracts/refunds/CONTRACT.md': sampleDoc,
      '.contracts/style/CONTRACT.md': packDoc,
      'docs/guide.md': '# Guide',
      'packages/sub/.contracts/refunds/CONTRACT.md': dupDoc,
      'src/a.ts': 'export const a = 1;',
      'vendor/lib.ts': 'export const v = 1;',
    },
  });

  const target = join(root, '.contracts/refunds/CONTRACT.md');
  const link = join(root, '.contracts/broken/link.md');

  await symlink(target, link);

  return root;
}

function compileConfigExemptions(tomlText: string): CompiledExemptions {
  const parsedConfig = parseConfig({ text: tomlText });
  const config = Result.getOrThrow(parsedConfig);
  const compiled = compileExemptions({ config });

  return Result.getOrThrow(compiled);
}

type ReadContractsForRootInput = Readonly<{ isPrivate: boolean; root: string; tomlText: string }>;

async function readContractsForRoot({
  isPrivate,
  root,
  tomlText,
}: ReadContractsForRootInput): ReturnType<typeof readProjectContracts> {
  const exemptions = compileConfigExemptions(tomlText);
  const noOverride = Option.none<string>();
  const state = resolveStateDirectory({ configured: noOverride, root });

  return await readProjectContracts({ exemptions, project: { isPrivate, root, state } });
}

async function checkDiscoveryWithExemptionsPackExemptAndDuplicates(context: TestContext): Promise<void> {
  const root = await createDiscoveryFixtureProject(context);
  const loaded = await readContractsForRoot({ isPrivate: false, root, tomlText: EXEMPTIONS_TOML });
  const inventory = Result.getOrThrow(loaded);
  const names = inventory.contracts.map((item) => item.name);
  const style = inventory.contracts.find((item) => item.name === 'style');

  const checks = [
    inventory.problems.length,
    style?.governed.includes('src/a.ts') ?? false,
    style?.governed.includes('docs/guide.md') ?? false,
    style?.governed.includes('vendor/lib.ts') ?? false,
  ];

  assert.deepEqual(names, ['refunds', 'style']);
  assert.deepEqual(checks, [2, true, false, false]);
}

async function checkStateDirectoryPreparation(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/app.ts': 'export const x = 1;' } });
  const noOverride = Option.none<string>();
  const state = resolveStateDirectory({ configured: noOverride, root });
  const prepared = await prepareStateDirectory({ state });
  const ignoreDisk = join(state.path, '.gitignore');
  const ignoreText = await readFile(ignoreDisk, 'utf-8');
  const project = { isPrivate: true, root, state };
  const expectedDir = buildContractDirectory({ name: 'secret', project, scope: '' });
  const isPrepared = Result.isSuccess(prepared);

  assert.deepEqual([isPrepared, ignoreText, expectedDir], [true, '*\n', '.tenet/private/.contracts/secret']);
}

async function checkStatePathBuilders(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const noOverride = Option.none<string>();
  const state = resolveStateDirectory({ configured: noOverride, root });
  const privatePath = buildPrivateContractPath({ name: 'secret', scope: '', state });
  const verdictsPath = buildVerdictsPath({ state });
  const checks = [privatePath.endsWith('secret'), verdictsPath.endsWith('verdicts.jsonl')];

  assert.deepEqual(checks, [true, true]);
}

async function checkPrivateModeDiscovery(context: TestContext): Promise<void> {
  const secretDoc = buildSampleDocument({ frontmatter: 'name: secret\ndescription: Private rule.\ngoverns: src/**' });
  const files = { [`.tenet/private/.contracts/secret/${CONTRACT_FILE}`]: secretDoc, 'src/app.ts': 'export const x = 1;' };
  const root = await makeProject({ context, files });
  const loaded = await readContractsForRoot({ isPrivate: true, root, tomlText: '' });
  const inventory = Result.getOrThrow(loaded);
  const names = inventory.contracts.map((item) => item.name);

  assert.deepEqual(names, ['secret']);
  assert.deepEqual(inventory.contracts[0]?.governed, ['src/app.ts']);
}

void describe('contracts discovery', () => {
  void it('lists project files honoring .gitignore, .git/info/exclude, and skipping internal/nested dirs', async (context) =>
    await checkListFilesHonorsIgnoreAndSkipsInternalDirs(context));
  void it('discovers contracts, enforces exemptions/pack exemptions, and reports broken/duplicate contracts', async (context) =>
    await checkDiscoveryWithExemptionsPackExemptAndDuplicates(context));
  void it('prepares StateDirectory and builds private contract directory', async (context) =>
    await checkStateDirectoryPreparation(context));
  void it('builds verdict and private contract paths', async (context) =>
    await checkStatePathBuilders(context));
  void it('discovers private contracts in --private mode', async (context) => await checkPrivateModeDiscovery(context));
});
