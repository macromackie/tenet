/**
 * The shape of the pack: every document follows the contract format, and every finished
 * contract is complete. A finished contract has a canonical cases file with a good, a bug and a
 * rewrite for every clause, a check file for every script clause, trees that exist and hold no
 * link, and no file under `assets/` that no clause uses.
 */
import assert from 'node:assert/strict';
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { canonical, CONTRACTS, FINISHED, KINDS, NAMES, PACK, readCases, readContract } from './support.mjs';

const IMPORT = /^import .* from '(?<target>\.\/[^']+)';$/gmu;

/** @param {string} folder */
function listFiles(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => !entry.isDirectory()).map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)));
}

/**
 * The check files a command reaches: its script and every local module that script imports,
 * outside the shared lib.
 * @param {{ checks: string, script: string }} input
 */
function reachedChecks({ checks, script }) {
  const reached = new Set();
  const pending = [script];
  while (pending.length > 0) {
    const file = pending.pop() ?? '';
    if (reached.has(file) || file.startsWith('lib/')) {
      continue;
    }
    reached.add(file);
    for (const match of readFileSync(path.join(checks, file), 'utf-8').matchAll(IMPORT)) {
      pending.push(path.normalize(path.join(path.dirname(file), match.groups?.target ?? '')));
    }
  }
  return reached;
}

test('the pack manifest detects exactly the files its contracts govern', () => {
  const manifest = readFileSync(path.join(PACK, 'pack.toml'), 'utf-8');
  const governed = new Set(NAMES.flatMap((name) => [...readContract(name).text.matchAll(/^ {2}- "(?<glob>[^"]+)"$/gmu)].map((match) => match.groups?.glob ?? '')));
  const detected = JSON.parse(/^detect = (?<list>\[.*\])$/mu.exec(manifest)?.groups?.list ?? '[]');
  assert.ok(/^name = "python"$/mu.test(manifest));
  const covered = new Set([...governed].map((glob) => `**/${path.posix.basename(glob)}`));
  assert.deepEqual([...covered].toSorted(), [...detected].toSorted());
});

console.log(`python pack: ${FINISHED.length} finished contracts, ${NAMES.length - FINISHED.length} not finished yet`);

for (const name of NAMES) {
  describe(name, () => {
    const { clauses, text } = readContract(name);
    test('follows the contract format', () => {
      assert.ok(text.startsWith(`---\nname: ${name}\ndescription: `));
      assert.equal(text.match(/^# /gmu)?.length, 1);
      assert.ok(clauses.length > 0);
      assert.equal(new Set(clauses.map((clause) => clause.id)).size, clauses.length);
      for (const clause of clauses) {
        assert.equal(clause.source, 'Pack.', clause.sentence);
        assert.ok(clause.sentence.length <= 200 && clause.sentence.endsWith('.'), clause.sentence);
      }
      assert.ok(!existsSync(path.join(CONTRACTS, name, 'assets/checks/lib')));
      // The pack exam writes the receipt; it names this contract and only its clauses.
      const receiptPath = path.join(CONTRACTS, name, 'assets/receipt.json');
      if (existsSync(receiptPath)) {
        const receipt = JSON.parse(readFileSync(receiptPath, 'utf-8'));
        assert.equal(receipt.contract, name);
        const ids = new Set(clauses.map((clause) => clause.id));
        assert.deepEqual(Object.keys(receipt.clauses).filter((id) => !ids.has(id)), []);
      }
    });
    if (!FINISHED.includes(name)) {
      return;
    }
    const assets = path.join(CONTRACTS, name, 'assets');
    test('every clause has a canonical cases file with each kind, and every tree exists without links', () => {
      for (const clause of clauses) {
        const { cases, text: raw } = readCases({ assets, id: clause.id });
        assert.equal(raw, `${JSON.stringify(canonical(cases), null, 2)}\n`, clause.id);
        assert.equal(cases.clause, clause.id);
        assert.equal(cases.schema, 'tenet.cases/1');
        assert.deepEqual(KINDS.filter((kind) => !cases.cases.some((entry) => entry.kind === kind)), [], clause.id);
        for (const entry of cases.cases) {
          assert.ok(entry.tree.startsWith(`cases/${clause.id}/`) && !entry.tree.split('/').includes('..'), entry.tree);
          assert.equal(entry.expected, entry.kind === 'bug' ? 'violated' : 'holds', entry.name);
          assert.ok(entry.why.length > 0 && listFiles(path.join(assets, entry.tree)).length > 0, entry.name);
          for (const file of listFiles(path.join(assets, entry.tree))) {
            assert.ok(!lstatSync(path.join(assets, entry.tree, file)).isSymbolicLink(), file);
          }
        }
      }
    });
    test('every script clause has its check, and every file under assets is used by a clause', () => {
      const used = new Set();
      for (const clause of clauses) {
        const { cases } = readCases({ assets, id: clause.id });
        used.add(`cases/${clause.id}.json`);
        for (const entry of cases.cases) {
          for (const file of listFiles(path.join(assets, entry.tree))) {
            used.add(path.join(entry.tree, file));
          }
        }
        const script = /\{assets\}\/checks\/(?<file>\S+)/u.exec(clause.command ?? '')?.groups?.file;
        if (script !== undefined) {
          assert.ok(existsSync(path.join(assets, 'checks', script)), script);
          for (const file of reachedChecks({ checks: path.join(assets, 'checks'), script })) {
            used.add(path.join('checks', file));
          }
        }
      }
      // The receipt is the exam's record of every clause.
      assert.deepEqual(listFiles(assets).filter((file) => !used.has(file) && file !== 'receipt.json'), []);
    });
  });
}
