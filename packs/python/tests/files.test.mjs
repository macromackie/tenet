/**
 * The files a check judges: a file that is not valid Python is skipped with a note, and with
 * `TENET_FILES` set only the listed files are judged. The probe is a check built on the lib, run
 * from a synced copy the way `tenet scan` runs a contract's checks.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { PACK } from './support.mjs';

const PROBE = `import { runCheck } from './lib/index.mjs';

await runCheck({
  inspect: ({ source }) => source.code.filter((token) => token.value === 'breakpoint').map((token) => ({ label: 'remove it', offset: token.start })),
});
`;
const root = mkdtempSync(path.join(tmpdir(), 'python-pack-files-'));
const checks = path.join(root, 'checks');
after(() => {
  rmSync(root, { force: true, recursive: true });
});
cpSync(path.join(PACK, 'lib'), path.join(checks, 'lib'), { recursive: true });
writeFileSync(path.join(checks, 'probe.mjs'), PROBE);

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
 * Run the probe on a scope, with `TENET_FILES` set when a list path is given.
 * @param {{ list?: string, scope: string }} input
 */
function runProbe({ list, scope }) {
  const env = { ...process.env };
  delete env.TENET_FILES;
  const result = spawnSync(process.execPath, [path.join(checks, 'probe.mjs'), scope], { cwd: root, encoding: 'utf-8', env: list === undefined ? env : { ...env, TENET_FILES: list } });
  const paths = [...result.stdout.matchAll(/^TENET_FINDING: (?<json>.+)$/gmu)].map((match) => JSON.parse(match.groups?.json ?? '{}').path);
  return { paths, status: result.status, stderr: result.stderr };
}

const scope = writeScope({
  files: {
    '.venv/lib/tool.py': 'breakpoint()\n',
    'src/a.py': 'breakpoint()\n',
    'src/b.py': 'breakpoint()\n',
    'src/fixture.py': 'x = "open\n',
  },
  name: 'project',
});

describe('a file the check cannot read', () => {
  test('is skipped with a note, and the exit code comes from the other files', () => {
    const result = runProbe({ scope });
    assert.equal(result.status, 1);
    assert.deepEqual(result.paths, ['src/a.py', 'src/b.py']);
    assert.equal(result.stderr, 'check note: skipped src/fixture.py: line 1: unterminated string literal\n');
    const clean = writeScope({ files: { 'src/fixture.py': 'x = "open\n', 'src/ok.py': 'x = 1\n' }, name: 'clean' });
    assert.equal(runProbe({ scope: clean }).status, 0);
  });

  test('a missing scope ends with exit code 2', () => {
    assert.equal(runProbe({ scope: path.join(root, 'missing') }).status, 2);
  });
});

describe('TENET_FILES', () => {
  test('a listed file is judged and a file not on the list is not, even where the walk would skip it', () => {
    const list = path.join(root, 'files.txt');
    writeFileSync(list, '.venv/lib/tool.py\nsrc/a.py\nsrc/fixture.py\n');
    const result = runProbe({ list, scope });
    assert.equal(result.status, 1);
    assert.deepEqual(result.paths, ['.venv/lib/tool.py', 'src/a.py']);
    assert.match(result.stderr, /^check note: skipped src\/fixture\.py: /u);
  });

  test('an empty list judges nothing', () => {
    const list = path.join(root, 'empty.txt');
    writeFileSync(list, '');
    assert.deepEqual(runProbe({ list, scope }), { paths: [], status: 0, stderr: '' });
  });

  test('a list that cannot be read ends with exit code 2 without printing its path', () => {
    const list = path.join(root, 'no-such-list.txt');
    const result = runProbe({ list, scope });
    assert.equal(result.status, 2);
    assert.deepEqual(result.paths, []);
    assert.ok(!result.stderr.includes(list), result.stderr);
  });
});
