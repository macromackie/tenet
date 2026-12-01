/**
 * The pack's shape: every clause comes from the pack, and every finished contract has a complete
 * exam for each clause, with trees that exist and assets that some clause uses.
 */
import assert from 'node:assert/strict';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { CONTRACTS, canonical, finished, listTree, names, readClauses, unfinished } from './support.mjs';

const EXPECTED = { bug: 'violated', fix: 'holds', good: 'holds', rewrite: 'holds' };
const RELATIVE_IMPORT = /from '\.\/(?<file>[^']+)'/gu;

/**
 * The check files a contract's clauses use: each file a Check line names, and the files those
 * import by a relative path outside `lib/`, transitively.
 * @param {string} name
 * @returns {Set<string>}
 */
function readUsedChecks(name) {
  const checks = path.join(CONTRACTS, name, 'assets/checks');
  const used = new Set();
  const queue = readClauses(name)
    .map((clause) => /\{assets\}\/(?<file>checks\/\S+)/u.exec(clause.command ?? '')?.groups?.file)
    .filter((file) => file !== undefined);

  for (const file of queue) {
    if (used.has(file) || !existsSync(path.join(CONTRACTS, name, 'assets', file))) {
      continue;
    }

    used.add(file);

    for (const match of readFileSync(path.join(CONTRACTS, name, 'assets', file), 'utf-8').matchAll(RELATIVE_IMPORT)) {
      if (!match.groups.file.startsWith('lib/')) {
        queue.push(path.posix.join(path.posix.dirname(file), match.groups.file));
      }
    }
  }

  return existsSync(checks) ? used : new Set();
}

test('the pack has its contracts, only the pack carries the shared lib, and each receipt names its own clauses', (context) => {
  context.diagnostic(`${finished.length} finished contracts, ${unfinished.length} unfinished: ${unfinished.join(', ')}`);
  assert.ok(names.length >= 29, `${names.length} contracts`);

  for (const name of names) {
    assert.ok(!existsSync(path.join(CONTRACTS, name, 'assets/checks/lib')), name);
    // The pack exam writes the receipt; it names this contract and only its clauses.
    const receiptPath = path.join(CONTRACTS, name, 'assets/receipt.json');
    if (existsSync(receiptPath)) {
      const receipt = JSON.parse(readFileSync(receiptPath, 'utf-8'));
      const ids = new Set(readClauses(name).map((clause) => clause.id));
      assert.equal(receipt.contract, name);
      assert.deepEqual(Object.keys(receipt.clauses).filter((id) => !ids.has(id)), [], name);
    }
  }
});

test('every clause of every contract has the source line Pack.', () => {
  for (const name of names) {
    for (const clause of readClauses(name)) {
      assert.equal(clause.source, 'Pack.', `${name}: ${clause.sentence}`);
      assert.ok(clause.sentence.length <= 200 && clause.sentence.endsWith('.'), clause.sentence);
    }
  }
});

for (const name of finished) {
  describe(`${name} is complete`, () => {
    const assets = path.join(CONTRACTS, name, 'assets');
    const usedCases = new Set();

    for (const clause of readClauses(name)) {
      test(`${clause.id} has a canonical cases file with a good, a bug and a rewrite case on trees that exist`, () => {
        const file = `cases/${clause.id}.json`;
        const text = readFileSync(path.join(assets, file), 'utf-8');
        const cases = JSON.parse(text);

        usedCases.add(file);
        assert.equal(text, `${JSON.stringify(canonical(cases), null, 2)}\n`);
        assert.deepEqual(Object.keys(cases).toSorted(), ['cases', 'clause', 'schema']);
        assert.equal(cases.schema, 'tenet.cases/1');
        assert.equal(cases.clause, clause.id);
        assert.equal(new Set(cases.cases.map((entry) => entry.name)).size, cases.cases.length, 'case names repeat');

        for (const kind of ['bug', 'good', 'rewrite']) {
          assert.ok(cases.cases.some((entry) => entry.kind === kind), `no ${kind} case`);
        }

        for (const entry of cases.cases) {
          assert.equal(entry.expected, EXPECTED[entry.kind], entry.name);
          assert.ok(entry.why.length > 0 && entry.why.endsWith('.'), entry.name);
          assert.equal(entry.tree, `cases/${clause.id}/${entry.name}`);

          const files = listTree(path.join(assets, entry.tree));

          assert.ok(files.length > 0, `${entry.tree} is empty`);

          for (const tree of files) {
            assert.ok(!lstatSync(path.join(assets, entry.tree, tree)).isSymbolicLink(), `${entry.tree}/${tree} is a link`);
            usedCases.add(`${entry.tree}/${tree}`);
          }
        }
      });
    }

    test('every file under assets/ is used by a clause', () => {
      const used = readUsedChecks(name);

      assert.deepEqual(readdirSync(assets).toSorted().filter((entry) => !['cases', 'checks', 'receipt.json'].includes(entry)), []);

      // The receipt is the exam's record of every clause.
      for (const file of listTree(assets).filter((one) => one !== 'receipt.json')) {
        assert.ok(usedCases.has(file) || used.has(file), `${name}/assets/${file} is used by no clause`);
      }
    });
  });
}
