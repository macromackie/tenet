/**
 * The shape of every contract, and for each finished one: every clause has a canonical cases
 * file with a good, a bug and a rewrite case, every tree it names exists and holds no link, and
 * every file under `assets/` is used by a clause.
 */
import assert from 'node:assert/strict';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { CONTRACTS, FINISHED, NAMES, canonical, readClauses } from './support.mjs';

const IMPORT = /from '\.\/(?<file>[\w-]+\.mjs)'/gu;
const SCRIPT = /\{assets\}\/(?<file>checks\/[\w-]+\.mjs)/u;

/**
 * Every file under a folder, relative to it, links included.
 * @param {string} folder
 */
function listTree(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
}

/**
 * The check scripts a contract's clauses run, with the helpers they import, relative to `assets/`.
 * @param {string} name
 */
function listUsedChecks(name) {
  const assets = path.join(CONTRACTS, name, 'assets');
  const pending = readClauses(name).flatMap((clause) => SCRIPT.exec(clause.command ?? '')?.groups?.file ?? []);
  const used = new Set();
  for (const file of pending) {
    if (!used.has(file) && existsSync(path.join(assets, file))) {
      used.add(file);
      const text = readFileSync(path.join(assets, file), 'utf-8');
      pending.push(...[...text.matchAll(IMPORT)].map((match) => `checks/${match.groups.file}`));
    }
  }
  return used;
}

test(`the pack has 20 contracts; ${NAMES.length - FINISHED.length} are documents without cases yet`, () => {
  assert.equal(NAMES.length, 20);
  process.stdout.write(`# unfinished contracts: ${NAMES.length - FINISHED.length} of ${NAMES.length}\n`);
});

for (const name of NAMES) {
  test(`${name} has its name, Pack. clauses of one plain sentence, and no copy of the lib`, () => {
    const text = readFileSync(path.join(CONTRACTS, name, 'CONTRACT.md'), 'utf-8');
    assert.ok(text.startsWith(`---\nname: ${name}\n`));
    const clauses = readClauses(name);
    assert.ok(clauses.length > 0);
    assert.equal(new Set(clauses.map((clause) => clause.id)).size, clauses.length);
    for (const clause of clauses) {
      assert.equal(clause.source, 'Pack.', clause.sentence);
      assert.ok(clause.sentence.length <= 200 && clause.sentence.endsWith('.'), clause.sentence);
    }
    assert.ok(!existsSync(path.join(CONTRACTS, name, 'assets/checks/lib')));
  });
}

for (const name of FINISHED) {
  const assets = path.join(CONTRACTS, name, 'assets');
  describe(`${name} is complete`, () => {
    const trees = new Set();
    const caseFiles = new Set();
    for (const clause of readClauses(name)) {
      test(`${clause.id} has a canonical cases file with every kind, and its trees`, () => {
        const file = `cases/${clause.id}.json`;
        caseFiles.add(file);
        const text = readFileSync(path.join(assets, file), 'utf-8');
        const cases = JSON.parse(text);
        assert.equal(text, `${JSON.stringify(canonical(cases), null, 2)}\n`);
        assert.equal(cases.schema, 'tenet.cases/1');
        assert.equal(cases.clause, clause.id);
        const kinds = new Set(cases.cases.map((entry) => entry.kind));
        for (const kind of ['bug', 'good', 'rewrite']) {
          assert.ok(kinds.has(kind), `no ${kind} case`);
        }
        for (const entry of cases.cases) {
          assert.equal(entry.expected, entry.kind === 'bug' ? 'violated' : 'holds', entry.name);
          assert.ok(entry.why.length > 0 && entry.tree === `cases/${clause.id}/${entry.name}`, entry.name);
          const files = listTree(path.join(assets, entry.tree));
          assert.ok(files.length > 0, entry.tree);
          for (const inside of files) {
            assert.ok(!lstatSync(path.join(assets, entry.tree, inside)).isSymbolicLink(), `${entry.tree}/${inside} is a link`);
          }
          trees.add(entry.tree);
        }
        if (clause.command !== undefined) {
          assert.ok(existsSync(path.join(assets, SCRIPT.exec(clause.command)?.groups?.file ?? '')), clause.command);
        }
      });
    }
    test('every file under assets/ is used by a clause', () => {
      const used = listUsedChecks(name);
      // The receipt is the exam's record of every clause.
      for (const file of listTree(assets).filter((one) => one !== 'receipt.json')) {
        const inTree = [...trees].some((tree) => file.startsWith(`${tree}/`));
        assert.ok(used.has(file) || caseFiles.has(file) || inTree, `${file} is not used`);
      }
    });
  });
}
