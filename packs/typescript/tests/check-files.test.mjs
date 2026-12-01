/**
 * Which files a check judges: a file it cannot read is skipped with a note and the exit code
 * comes from the other files, and with `TENET_FILES` set only the listed files are judged.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { after, test } from 'node:test';
import { syncFinished } from './support.mjs';

const synced = syncFinished();
const work = mkdtempSync(path.join(tmpdir(), 'typescript-files-'));
const NO_ANY = path.join(synced, 'typescript-strict-types/assets/checks/no-any.mjs');
const FILE_NAMES = path.join(synced, 'typescript-naming/assets/checks/file-names.mjs');
const IMPORT_CYCLE = path.join(synced, 'typescript-modules/assets/checks/import-cycle.mjs');
const FINDING = /^TENET_FINDING: (?<json>.+)$/gmu;

after(() => {
  rmSync(work, { force: true, recursive: true });
});

/**
 * A new scope folder with the given files.
 * @param {Record<string, string>} files
 * @returns {string}
 */
function makeScope(files) {
  const scope = mkdtempSync(path.join(work, 'scope-'));

  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(scope, file)), { recursive: true });
    writeFileSync(path.join(scope, file), text);
  }

  return scope;
}

/**
 * Run one check on a scope, with `TENET_FILES` naming `list` when it is given.
 * @param {{ check: string, list?: string, scope: string }} input
 */
function runCheck({ check, list, scope }) {
  const env = { ...process.env };

  delete env.TENET_FILES;

  const result = spawnSync(process.execPath, [check, scope], { cwd: work, encoding: 'utf-8', env: list === undefined ? env : { ...env, TENET_FILES: list } });
  const paths = [...result.stdout.matchAll(FINDING)].map((match) => JSON.parse(match.groups.json).path);

  return { paths: [...new Set(paths)].toSorted(), status: result.status, stderr: result.stderr };
}

/**
 * Write a file list for `TENET_FILES` and return its path.
 * @param {readonly string[]} files
 * @returns {string}
 */
function writeList(files) {
  const list = path.join(mkdtempSync(path.join(work, 'list-')), 'files.txt');

  writeFileSync(list, files.map((file) => `${file}\n`).join(''));

  return list;
}

const BROKEN = 'export const = ;\n';
const USES_ANY = 'export const value: any = 1;\n';
const CLEAN = 'export const value = 1;\n';

test('a file that is not valid TypeScript is skipped with a note, and the exit code comes from the other files', () => {
  const holds = runCheck({ check: NO_ANY, scope: makeScope({ 'broken.ts': BROKEN, 'clean.ts': CLEAN }) });
  const violated = runCheck({ check: NO_ANY, scope: makeScope({ 'broken.ts': BROKEN, 'uses-any.ts': USES_ANY }) });
  const cycle = runCheck({ check: IMPORT_CYCLE, scope: makeScope({ 'a.ts': "import './b.ts';\n", 'b.ts': "import './a.ts';\n", 'broken.ts': BROKEN }) });

  assert.equal(holds.status, 0, holds.stderr);
  assert.match(holds.stderr, /^check note: skipped broken\.ts: \S.*$/mu);
  assert.equal(holds.stderr.trim().split('\n').length, 1, holds.stderr);
  assert.equal(violated.status, 1, violated.stderr);
  assert.deepEqual(violated.paths, ['uses-any.ts']);
  assert.match(violated.stderr, /^check note: skipped broken\.ts: /mu);
  assert.equal(cycle.status, 1, cycle.stderr);
  assert.match(cycle.stderr, /^check note: skipped broken\.ts: /mu);
});

test('with TENET_FILES set, only the listed files are judged, even in a folder the walk skips', () => {
  const scope = makeScope({ 'BadName.ts': USES_ANY, 'listed.ts': USES_ANY, 'node_modules/kept/Vendor.ts': USES_ANY, 'unlisted.ts': USES_ANY });
  const list = writeList(['README.md', 'listed.ts', 'node_modules/kept/Vendor.ts']);

  assert.deepEqual(runCheck({ check: NO_ANY, list, scope }).paths, ['listed.ts', 'node_modules/kept/Vendor.ts']);
  assert.deepEqual(runCheck({ check: FILE_NAMES, list, scope }).paths, ['node_modules/kept/Vendor.ts']);
  assert.equal(runCheck({ check: NO_ANY, list: writeList([]), scope }).status, 0);
});

test('without TENET_FILES the check walks the scope as before', () => {
  const scope = makeScope({ 'BadName.ts': USES_ANY, 'listed.ts': USES_ANY, 'node_modules/kept/Vendor.ts': USES_ANY });

  assert.deepEqual(runCheck({ check: NO_ANY, scope }).paths, ['BadName.ts', 'listed.ts']);
  assert.deepEqual(runCheck({ check: FILE_NAMES, scope }).paths, ['BadName.ts']);
});

test('a file list that cannot be read, or a missing scope, ends with exit code 2', () => {
  const scope = makeScope({ 'clean.ts': CLEAN });
  const unreadable = runCheck({ check: NO_ANY, list: path.join(work, 'no-such-list.txt'), scope });

  assert.equal(unreadable.status, 2, unreadable.stderr);
  assert.match(unreadable.stderr, /^check error: cannot read the file list that TENET_FILES names/mu);
  assert.equal(runCheck({ check: NO_ANY, scope: path.join(work, 'no-such-scope') }).status, 2);
  assert.equal(runCheck({ check: FILE_NAMES, list: path.join(work, 'no-such-list.txt'), scope }).status, 2);
});
