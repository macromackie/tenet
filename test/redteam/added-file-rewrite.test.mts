/**
 * Red team: a check tied to the shape of today's code passed an exam whose rewrites never added a file, and later
 * flagged an equivalent rewrite that moved code into a new file. Each test runs the real sandbox.
 */

import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import type { Examined } from 'tenet/gate';
import type { Case, CheckEntry, Edit } from 'tenet/protocol';
import { runGateExam } from '../gate/index.mts';
import { makeProject } from '../sandbox/index.mts';
import { BUG_EDIT, buildGateExam, buildRealRunChecks, buildTestContract, CLAUSE, REFUNDS_PATH, REFUNDS_SOURCE } from './support/index.mts';

/** The files a check reads: the governed list the runner wrote, one path per line. */
const READ_LISTED = [
  "import { readFileSync } from 'node:fs';",
  String.raw`const listed = readFileSync(process.env.TENET_FILES, 'utf8').split('\n').filter((path) => path.length > 0);`,
  "const texts = listed.map((path) => readFileSync(path, 'utf8'));",
].join('\n');

/** A check tied to today's shape: it allows only the imports the code has today, which are none. */
const TODAY_IMPORTS_CHECK = [
  READ_LISTED,
  "const imported = texts.flatMap((text) => [...text.matchAll(/from '([^']+)'/gv)].map((match) => match[1]));",
  "process.exit(imported.length === 0 && texts.some((text) => text.includes('Math.min(')) ? 0 : 1);",
  '',
].join('\n');

/** A check of behavior: no governed file takes the larger amount. */
const NO_MAX_CHECK = [READ_LISTED, "process.exit(texts.some((text) => text.includes('Math.max(')) ? 1 : 0);", ''].join('\n');

/** The edit that moves the cap into a new governed file. */
const IMPORT_CAP = [
  { find: 'export function refund', path: REFUNDS_PATH, replace: "import { cap } from './cap.ts';\n\nexport function refund" },
  { find: 'Math.min(charge, amount)', path: REFUNDS_PATH, replace: 'cap(charge, amount)' },
] as const;

type BuildAddCapInput = Readonly<{ call: string }>;

/** A case's edits that add `src/cap.ts`, which caps with `call`, and import it. */
function buildAddCap({ call }: BuildAddCapInput): readonly Edit[] {
  const helper = { find: '', path: 'src/cap.ts', replace: `export function cap(charge: number, amount: number): number {\n  return ${call}(charge, amount);\n}\n` };

  return [helper, ...IMPORT_CAP];
}

const CASES: readonly Case[] = [
  { edits: [], expected: 'holds', kind: 'good', name: 'as-is', why: 'The code as it is.' },
  { edits: [BUG_EDIT], expected: 'violated', kind: 'bug', name: 'max-for-min', why: 'The refund takes the larger amount.' },
  { edits: buildAddCap({ call: 'Math.min' }), expected: 'holds', kind: 'rewrite', name: 'cap-in-new-file', why: 'The cap moves to a new file.' },
  { edits: buildAddCap({ call: 'Math.max' }), expected: 'violated', kind: 'bug', name: 'max-in-new-file', why: 'The new file takes the larger amount.' },
];

const TODAY_IMPORTS: CheckEntry = { files: {}, run: ['node', '{assets}/checks/imports.mjs'] };
const NO_MAX: CheckEntry = { files: {}, run: ['node', '{assets}/checks/no-max.mjs'] };

/** Input of `runAddedFileExam`: the test's context and the one candidate check. */
type RunAddedFileExamInput = Readonly<{ check: CheckEntry; context: TestContext }>;

/** Examines the refunds clause on `CASES` in a real project, with one candidate check. */
async function runAddedFileExam({ check, context }: RunAddedFileExamInput): Promise<Examined> {
  const files = {
    '.contracts/refunds/assets/checks/imports.mjs': TODAY_IMPORTS_CHECK,
    '.contracts/refunds/assets/checks/no-max.mjs': NO_MAX_CHECK,
    [REFUNDS_PATH]: REFUNDS_SOURCE,
  };

  const root = await makeProject({ context, files });
  const contract = buildTestContract({ checks: {}, scope: '' });
  const runChecks = buildRealRunChecks({ clause: CLAUSE, contract });
  const cases = { cases: CASES, clause: CLAUSE, schema: 'tenet.cases/1' } as const;
  const input = buildGateExam({ overrides: { cases, checks: [check], contract, root, runChecks }, rows: {} });

  return await runGateExam(input);
}

void describe('an exam whose cases add a file', () => {
  // Clause (gate): A check is listed in the receipt only if it gives `holds` on every case that must hold.
  // Clause (gate): An exam has at least one case that must hold, one bug that must be violated and one equivalent rewrite that must hold.
  void it('drops a check that allows only the imports of today, and tells the keeper the rewrite it failed', async (context) => {
    const examined = await runAddedFileExam({ check: TODAY_IMPORTS, context });
    const dropped = examined.dropped.map((check) => check.run);
    const alarm = examined.feedback.at(0);

    assert.deepEqual(dropped, [TODAY_IMPORTS.run]);
    assert.deepEqual(alarm, { case: 'cap-in-new-file', clause: CLAUSE, got: ['violated', 'violated', 'violated'], kind: 'rewrite' });
    assert.equal(examined.entry.settled_by, 'none');
  });

  // Clause (sandbox): A check is told which files its contract governs.
  void it('settles the clause by a check that reads the added file from TENET_FILES', async (context) => {
    const examined = await runAddedFileExam({ check: NO_MAX, context });
    const listed = examined.entry.checks.map((check) => check.run);

    assert.deepEqual(listed, [NO_MAX.run]);
    assert.deepEqual(examined.feedback, []);
    assert.equal(examined.entry.settled_by, 'script');
  });
});
