/**
 * The files a check judges: a source or manifest that does not parse is skipped with a note,
 * and with `TENET_FILES` set only the listed files are judged. The probes are checks built on
 * the lib, run from a synced copy the way `tenet scan` runs a contract's checks.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { PACK } from './support.mjs';

const SOURCE_PROBE = `import { runCheck } from './lib/index.mjs';

await runCheck({
  inspect: ({ source }) => source.code.filter((token) => token.value === 'todo').map((token) => ({ label: 'finish it', offset: token.start })),
});
`;
const MANIFEST_PROBE = `import { readCargo, runScopeCheck } from './lib/index.mjs';

await runScopeCheck({
  inspect: async ({ scope }) => (await readCargo({ scope })).packages.map(({ manifest }) => ({ column: 1, label: 'a package', line: 1, path: manifest.path })),
});
`;
const root = mkdtempSync(path.join(tmpdir(), 'rust-pack-files-'));
const checks = path.join(root, 'checks');
after(() => {
  rmSync(root, { force: true, recursive: true });
});
cpSync(path.join(PACK, 'lib'), path.join(checks, 'lib'), { recursive: true });
writeFileSync(path.join(checks, 'source.mjs'), SOURCE_PROBE);
writeFileSync(path.join(checks, 'manifest.mjs'), MANIFEST_PROBE);

/**
 * Write a scope tree and return its folder.
 * @param {{ files: Record<string, string>, name: string }} input
 */
function writeScope({ files, name }) {
  const scope = path.join(root, name);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(scope, file)), { recursive: true });
    writeFileSync(path.join(scope, file), text);
  }
  return scope;
}

/**
 * Run a probe on a scope, with `TENET_FILES` set when a list path is given.
 * @param {{ list?: string, probe: string, scope: string }} input
 */
function runProbe({ list, probe, scope }) {
  const env = { ...process.env };
  delete env.TENET_FILES;
  const result = spawnSync(process.execPath, [path.join(checks, probe), scope], { cwd: root, encoding: 'utf-8', env: list === undefined ? env : { ...env, TENET_FILES: list } });
  const paths = [...result.stdout.matchAll(/^TENET_FINDING: (?<json>.+)$/gmu)].map((match) => JSON.parse(match.groups?.json ?? '{}').path);
  return { paths, status: result.status, stderr: result.stderr };
}

const scope = writeScope({
  files: {
    'Cargo.toml': '[workspace]\nmembers = ["crates/*"]\n',
    'crates/a/Cargo.toml': '[package]\nname = "a"\n',
    'crates/a/src/lib.rs': 'pub fn a() { todo!() }\n',
    'crates/b/Cargo.toml': '[package]\nname = \n',
    'crates/b/src/lib.rs': 'pub fn b() { todo!() }\n',
    'crates/b/src/fixture.rs': '/* open\n',
    'target/debug/build.rs': 'fn main() { todo!() }\n',
  },
  name: 'project',
});

describe('a file the check cannot read', () => {
  test('a source that does not tokenize is skipped with a note, and the exit code comes from the other files', () => {
    const result = runProbe({ probe: 'source.mjs', scope });
    assert.equal(result.status, 1);
    assert.deepEqual(result.paths, ['crates/a/src/lib.rs', 'crates/b/src/lib.rs']);
    assert.equal(result.stderr, 'check note: skipped crates/b/src/fixture.rs: line 1: unterminated block comment\n');
    const clean = writeScope({ files: { 'src/fixture.rs': '/* open\n', 'src/lib.rs': 'pub fn a() {}\n' }, name: 'clean' });
    assert.equal(runProbe({ probe: 'source.mjs', scope: clean }).status, 0);
  });

  test('a manifest that does not parse is skipped with a note', () => {
    const result = runProbe({ probe: 'manifest.mjs', scope });
    assert.equal(result.status, 1);
    assert.deepEqual(result.paths, ['crates/a/Cargo.toml']);
    assert.match(result.stderr, /^check note: skipped crates\/b\/Cargo\.toml: line 2: /u);
  });

  test('a missing scope ends with exit code 2', () => {
    assert.equal(runProbe({ probe: 'source.mjs', scope: path.join(root, 'missing') }).status, 2);
  });
});

describe('TENET_FILES', () => {
  const list = path.join(root, 'files.txt');
  writeFileSync(list, 'Cargo.toml\ncrates/b/src/lib.rs\ntarget/debug/build.rs\n');

  test('a listed source is judged and a source not on the list is not, even where the walk would skip it', () => {
    const result = runProbe({ list, probe: 'source.mjs', scope });
    assert.equal(result.status, 1);
    assert.deepEqual(result.paths, ['crates/b/src/lib.rs', 'target/debug/build.rs']);
  });

  test('a manifest read for context is not judged when it is not listed', () => {
    assert.deepEqual(runProbe({ list, probe: 'manifest.mjs', scope }).paths, []);
  });

  test('a list that cannot be read ends with exit code 2 without printing its path', () => {
    const missing = path.join(root, 'no-such-list.txt');
    const result = runProbe({ list: missing, probe: 'source.mjs', scope });
    assert.equal(result.status, 2);
    assert.deepEqual(result.paths, []);
    assert.ok(!result.stderr.includes(missing), result.stderr);
  });
});
