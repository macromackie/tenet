/**
 * Red team: a case's tree and a check's findings are supposed to stay inside the project. Each test failed before the
 * runner refused what leaves it, and now guards that refusal.
 */

import { strict as assert } from 'node:assert';
import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { runChecks } from '../sandbox/index.mts';
import { buildTestContract, makeNestedProject } from './support/index.mts';

const SH = '/bin/sh';
const SECRET = 'host-secret-7f3a';
const PROJECT_FILES = { 'pkg/a.txt': 'a\n' };
const OUTSIDE_FILES = { 'secret.txt': `${SECRET}\n` };
const READ_SECRET = { files: {}, run: [SH, '-c', 'cat secret.txt'] };

type RunLeakCheckInput = Readonly<{ root: string; tree: string }>;

/** Run the secret-reading check on a tree case, and say whether the secret showed and what the check gave. */
async function runLeakCheck({ root, tree }: RunLeakCheckInput): Promise<Readonly<{ hasLeaked: boolean; result: string }>> {
  const contract = buildTestContract({ checks: { leak: [READ_SECRET] }, scope: 'pkg' });
  const [run] = await runChecks({ clauses: ['leak'], contract, tree: { case: { tree }, root } });
  const leaked = run?.output.includes(SECRET) ?? false;

  return { hasLeaked: leaked, result: run?.result ?? 'none' };
}

async function checkTreeCaseWhosePathClimbs(context: TestContext): Promise<void> {
  const { root } = await makeNestedProject({ context, files: PROJECT_FILES, outside: OUTSIDE_FILES });
  const { hasLeaked, result } = await runLeakCheck({ root, tree: '../../../../../outside' });

  assert.equal(hasLeaked, false, 'a host file outside the project was copied into the view');
  assert.notEqual(result, 'holds');
}

async function checkTreeCaseThatIsLink(context: TestContext): Promise<void> {
  const { outside, root } = await makeNestedProject({ context, files: { ...PROJECT_FILES, 'pkg/.contracts/refunds/assets/cases/leak/x': '' }, outside: OUTSIDE_FILES });
  const link = join(root, 'pkg/.contracts/refunds/assets/cases/leak/outside');

  await symlink(outside, link);

  const { hasLeaked, result } = await runLeakCheck({ root, tree: 'cases/leak/outside' });

  assert.equal(hasLeaked, false, 'a linked host folder was copied into the view');
  assert.notEqual(result, 'holds');
}

async function checkFindingWithLine0Or(context: TestContext): Promise<void> {
  const { root } = await makeNestedProject({ context, files: PROJECT_FILES, outside: {} });

  const forged = [
    { label: 'zero line', line: 0, path: 'pkg/a.txt' },
    { label: 'negative line', line: -4, path: 'pkg/a.txt' },
    { label: 'climbs out', line: 1, path: '../outside/secret.txt' },
    { label: 'host file', line: 1, path: '/etc/passwd' },
  ];

  const lines = forged.map((finding) => `echo 'TENET_FINDING: ${JSON.stringify(finding)}'`).join('; ');
  const contract = buildTestContract({ checks: { forged: [{ files: {}, run: [SH, '-c', `${lines}; exit 1`] }] }, scope: 'pkg' });
  const [run] = await runChecks({ clauses: ['forged'], contract, tree: { root } });

  assert.equal(run?.result, 'violated');
  assert.deepEqual(run.findings, [], 'findings that point nowhere in the project were kept');
}

void describe('runner escapes', () => {
  // Clause (contract-format): A cases file lists exam cases as edits to the governed code or as small file trees.
  // Clause (sandbox): The sandbox hides the home folder, except toolchains and package caches, which are read-only.
  void it('a tree case whose path climbs out of assets cannot copy a host folder into the view', async (context) => await checkTreeCaseWhosePathClimbs(context));
  // Clause (contract-format): A cases file lists exam cases as edits to the governed code or as small file trees.
  // Clause (sandbox): The sandbox hides the home folder, except toolchains and package caches, which are read-only.
  void it('a tree case that is a link to a host folder cannot copy that folder into the view', async (context) => await checkTreeCaseThatIsLink(context));
  // Clause (sandbox): A check exits 0 for holds and 1 for violated, and any other ending is an error.
  // The finding shape in keepers: `path` is relative to the project root, and lines are 1-based.
  void it('a finding with line 0 or a path outside the project is dropped', async (context) => await checkFindingWithLine0Or(context));
});
