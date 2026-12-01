/**
 * Every check of a finished contract runs on every tree of its clause's cases, and gives exit 0
 * on the trees that must hold and exit 1 on the bugs, with findings that point into the tree. A
 * check runs once here: the pack self-test runs every exam three times through the gate, so a
 * check that wavers fails there.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { FINISHED, readClauses, runCommand, syncContract } from './support.mjs';

const FINDING = /^TENET_FINDING: (?<json>.+)$/gmu;
/** The cases of a clause run together. `runCommand` holds the checks to the machine's cores. */
const TOGETHER = { concurrency: true };

for (const name of FINISHED) {
  const { assets, remove } = syncContract(name);
  after(remove);
  describe(name, TOGETHER, () => {
    for (const clause of readClauses(name).filter((found) => found.command !== undefined)) {
      const cases = JSON.parse(readFileSync(path.join(assets, 'cases', `${clause.id}.json`), 'utf-8'));
      describe(clause.sentence, TOGETHER, () => {
        for (const entry of cases.cases) {
          test(`${entry.kind} ${entry.name} ${entry.expected}`, async () => {
            const scope = path.join(assets, entry.tree);
            const expected = entry.expected === 'holds' ? 0 : 1;
            const result = await runCommand({ assets, command: clause.command, scope });
            assert.equal(result.status, expected, `${result.stdout}${result.stderr}`);
            const findings = [...result.stdout.matchAll(FINDING)].map((match) => JSON.parse(match.groups.json));
            assert.equal(findings.length > 0, expected === 1, result.stdout);
            for (const finding of findings) {
              assert.deepEqual(Object.keys(finding).toSorted(), ['column', 'label', 'line', 'path']);
              assert.ok(finding.line >= 1 && readFileSync(path.join(scope, finding.path), 'utf-8').split('\n').length >= finding.line);
            }
          });
        }
      });
    }
  });
}
