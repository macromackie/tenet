/** Creates a temporary committed git project with `src/clamp.mjs` and an isolated `HOME` folder. */
import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import type { TestContext } from 'node:test';
import { runSubprocess } from './run-subprocess.mts';

const DEFAULT_PATH = '/usr/bin:/bin';
const PACKAGE_SOURCE = '{ "name": "clamp", "version": "1.0.0", "type": "module", "private": true }\n';

/** The fixture source file committed in the clamp test repository. */
export const CLAMP_SOURCE = [
  '/**',
  ' * Clamps `value` into the closed range [`low`, `high`].',
  ' * The result is never below `low` and never above `high`.',
  ' */',
  'export function clamp(value, low, high) {',
  '  return Math.min(high, Math.max(low, value));',
  '}',
  '',
].join('\n');

/** Temporary git project and isolated HOME folder for one binary CLI test. */
export type ClampProject = Readonly<{ home: string; root: string }>;

type RunGitInput = Readonly<{ args: readonly string[]; cwd: string }>;

async function runGit({ args, cwd }: RunGitInput): Promise<void> {
  const fullArgs = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args];
  const gitEnv = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', PATH: env['PATH'] ?? DEFAULT_PATH };
  const result = await runSubprocess({ args: fullArgs, command: 'git', cwd, env: gitEnv });

  assert.equal(result.code, 0, result.stderr);
}

async function writeProjectFiles(project: ClampProject): Promise<void> {
  const sourceDir = join(project.root, 'src');
  const clampFile = join(project.root, 'src/clamp.mjs');
  const packageFile = join(project.root, 'package.json');

  await mkdir(sourceDir, { recursive: true });
  await mkdir(project.home, { recursive: true });
  await writeFile(clampFile, CLAMP_SOURCE, 'utf-8');
  await writeFile(packageFile, PACKAGE_SOURCE, 'utf-8');
}

/** Creates a temporary committed git repository with `src/clamp.mjs` and an isolated `HOME` directory. */
export async function createClampProject(context: TestContext): Promise<ClampProject> {
  const systemTemp = tmpdir();
  const prefix = join(systemTemp, 'tenet-cli-binary-');
  const base = await mkdtemp(prefix);
  const project: ClampProject = { home: join(base, 'home'), root: join(base, 'project') };

  context.after(async () => {
    await rm(base, { force: true, recursive: true });
  });

  await writeProjectFiles(project);
  await runGit({ args: ['init', '-q', '-b', 'main'], cwd: project.root });
  await runGit({ args: ['add', '-A'], cwd: project.root });
  await runGit({ args: ['commit', '-q', '-m', 'start'], cwd: project.root });

  return project;
}
