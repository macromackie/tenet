/**
 * Enforces parity between local build scripts and GitHub Actions workflows: identical `bun build --compile` flags
 * between `package.json` and `release.yml`, and one pinned Bun version across `mise.toml`, `check.yml`, and
 * `release.yml`.
 */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { Option, Result, Schema } from 'effect';
import { settle } from 'tenet/cases';

const CORE_DIR = resolve(import.meta.dirname, '../..');
const PACKAGE_JSON_PATH = resolve(CORE_DIR, 'package.json');
const MISE_TOML_PATH = resolve(CORE_DIR, 'mise.toml');
const CHECK_WORKFLOW_PATH = resolve(CORE_DIR, '.github/workflows/check.yml');
const RELEASE_WORKFLOW_PATH = resolve(CORE_DIR, '.github/workflows/release.yml');

const REQUIRED_BUILD_FLAGS = [
  '--compile',
  '--minify',
  '--bytecode',
  '--format=esm',
  '--no-compile-autoload-dotenv',
  '--no-compile-autoload-bunfig',
] as const;

const BUN_PIN_PATTERN = /^\s*(?:bun\s*=|"bun-version":)\s*"(?<version>[^"]+)"$/gmv;
const BUN_BUILD_BLOCK_PATTERN = /bun build[\s\S]*?--outfile/v;

const OtherFields = Schema.Record(Schema.String, Schema.Unknown);
const BuildScriptField = Schema.Struct({ build: Schema.String });
const ScriptsField = Schema.StructWithRest(BuildScriptField, [OtherFields]);
const PackageFields = Schema.Struct({ scripts: ScriptsField });
const PackageObject = Schema.StructWithRest(PackageFields, [OtherFields]);
const PackageJsonSchema = Schema.fromJsonString(PackageObject);

const decodePackageJson = Schema.decodeUnknownOption(PackageJsonSchema, { onExcessProperty: 'error' });

type ExtractPinsInput = Readonly<{ label: string; text: string }>;

function extractBunPins({ label, text }: ExtractPinsInput): readonly string[] {
  const matches = [...text.matchAll(BUN_PIN_PATTERN)];

  const versions = matches.flatMap((match) => {
    const version = match.groups?.['version'];

    if (version === undefined) {
      return [];
    }

    return [version];
  });

  assert.ok(versions.length > 0, `expected at least one bun version pin in ${label}`);

  return versions;
}

function readReleaseBuildCommand(workflowText: string): string {
  const match = BUN_BUILD_BLOCK_PATTERN.exec(workflowText);

  assert.ok(match !== null, 'expected a `bun build` command in release.yml');

  return match[0].replaceAll(/\\\n\s*/gv, ' ');
}

type AssertBuildFlagsInput = Readonly<{ localBuild: string; releaseBuild: string }>;

function assertBuildFlagsMatch({ localBuild, releaseBuild }: AssertBuildFlagsInput): void {
  for (const flag of REQUIRED_BUILD_FLAGS) {
    const hasLocal = localBuild.includes(flag);
    const hasRelease = releaseBuild.includes(flag);

    assert.ok(hasLocal, `package.json scripts.build is missing ${flag}`);
    assert.ok(hasRelease, `release.yml bun build is missing ${flag}`);
  }
}

async function checkBuildFlagsMatchReleaseWorkflow(): Promise<void> {
  const packageText = await readFile(PACKAGE_JSON_PATH, 'utf-8');
  const releaseText = await readFile(RELEASE_WORKFLOW_PATH, 'utf-8');
  const decoded = decodePackageJson(packageText);
  const parsedPackage = Option.getOrThrow(decoded);
  const localBuild = parsedPackage.scripts.build;
  const releaseBuild = readReleaseBuildCommand(releaseText);

  assertBuildFlagsMatch({ localBuild, releaseBuild });
}

async function readMiseText(): Promise<string> {
  return await readFile(MISE_TOML_PATH, 'utf-8');
}

async function readMisePins(): Promise<readonly string[]> {
  const loaded = await settle({ run: readMiseText });

  if (Result.isFailure(loaded)) {
    return [];
  }

  return extractBunPins({ label: 'mise.toml', text: loaded.success });
}

async function checkBunVersionPinsMatch(): Promise<void> {
  const misePins = await readMisePins();
  const checkText = await readFile(CHECK_WORKFLOW_PATH, 'utf-8');
  const releaseText = await readFile(RELEASE_WORKFLOW_PATH, 'utf-8');

  const pins = [
    ...misePins,
    ...extractBunPins({ label: '.github/workflows/check.yml', text: checkText }),
    ...extractBunPins({ label: '.github/workflows/release.yml', text: releaseText }),
  ];

  const uniqueVersions = [...new Set(pins)];
  const versionList = uniqueVersions.join(', ');

  assert.equal(uniqueVersions.length, 1, `mismatched Bun version pins: ${versionList}`);
}

void describe('build and workflow Bun parity', () => {
  void it('uses identical bun build --compile flags in package.json and release.yml', async () => {
    await checkBuildFlagsMatchReleaseWorkflow();
  });

  void it('pins one identical Bun version across mise.toml, check.yml, and release.yml', async () => {
    await checkBunVersionPinsMatch();
  });
});
