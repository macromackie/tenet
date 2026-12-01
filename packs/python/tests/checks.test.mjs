/**
 * Every script check of every finished contract gives the expected answer on each case of its
 * clause: exit 0 on a tree that must hold, exit 1 with findings on a bug. Each contract runs from
 * a synced copy of its assets, with the pack's lib in `checks/lib/`. A check runs once here: the
 * pack self-test runs every exam three times through the gate, so a check that wavers fails there.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { FINISHED, readCases, readContract, runCommand, syncFinished } from './support.mjs';

const FINDING = /^TENET_FINDING: (?<json>.+)$/gmu;
/** The cases of a clause run together. `runCommand` holds the checks to the machine's cores. */
const TOGETHER = { concurrency: true };
const synced = syncFinished();
after(() => {
  synced.remove();
});

for (const name of FINISHED) {
  const assets = synced.assetsOf(name);
  describe(name, TOGETHER, () => {
    for (const clause of readContract(name).clauses.filter((found) => found.command !== undefined)) {
      describe(clause.sentence, TOGETHER, () => {
        for (const entry of readCases({ assets, id: clause.id }).cases.cases) {
          test(`${entry.kind} ${entry.name} ${entry.expected}`, async () => {
            const scope = path.join(assets, entry.tree);
            const expected = entry.expected === 'holds' ? 0 : 1;
            const result = await runCommand({ assets, command: clause.command ?? '', scope });
            assert.equal(result.status, expected, `${result.stdout}${result.stderr}`);
            const findings = [...result.stdout.matchAll(FINDING)].map((match) => JSON.parse(match.groups?.json ?? '{}'));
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
