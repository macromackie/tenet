/** Tests of how a keeper's fix is verified: the failing check runs again as every check runs, and an added file must be governed. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { CheckRun, Fix } from '../../protocol/index.mts';
import { openKeepers, readKeeper } from './support/index.mts';

const CLAUSE = 'an-empty-batch-returns-an-empty-result';

const FAILING_CHECK: CheckRun = { clause: CLAUSE, exit: 1, findings: [], ms: 5, output: 'expected []', result: 'violated', run: ['sh', '{assets}/checks/empty.sh'] };

/** A fix that adds a file under `refunds/`, which a `governs` glob of the contract matches, and edits the governed file. */
const ADDING_FIX: Fix = {
  edits: [
    { find: '', path: 'refunds/cap.ts', replace: 'export const cap = 0;\n' },
    { find: 'refund = 1', path: 'refunds.ts', replace: 'refund = 0' },
  ],
  summary: 'move the cap into a new file',
};

/** A fix that adds a file that no `governs` glob of the contract matches. */
const UNGOVERNED_FIX: Fix = { edits: [{ find: '', path: 'cap.ts', replace: 'export const cap = 0;\n' }], summary: 'add a cap file' };

type VerifyFixInput = { readonly fix: Fix };

/** The verified findings of one decision that carries `fix`, and the sandbox calls that verifying it made. */
async function verifyFix({ fix }: VerifyFixInput): Promise<readonly unknown[]> {
  const decisions = [{ clause: CLAUSE, findings: [{ fix, label: 'returns undefined', line: 1, path: 'src/refunds.ts' }], state: 'violated', why: 'An empty batch returns undefined.' }];
  const turns = [{ calls: [{ arguments: { decisions }, tool: 'submit_check' }] }];
  const opened = await openKeepers({ contracts: ['refunds'], recordings: [{ contract: 'refunds', job: 'check', turns }] });
  const job = { clauses: [CLAUSE], diff: null, failures: [FAILING_CHECK], tree: { root: opened.root } };
  const verified = await readKeeper({ name: 'refunds', opened }).check(job);
  const { sandbox } = opened.readSeen();

  await opened.close();

  return [verified[0]?.findings, sandbox.map((call) => call.files)];
}

/** Clause: sandbox/a-check-is-told-which-files-its-contract-governs (a fix's rerun, with the file the fix adds). */
async function checkAddedFileListed(): Promise<void> {
  const seen = await verifyFix({ fix: ADDING_FIX });
  const findings = [{ fix: ADDING_FIX, label: 'returns undefined', line: 1, path: 'src/refunds.ts' }];

  assert.deepEqual(seen, [findings, [['refunds.ts', 'refunds/cap.ts']]]);
}

/** Clause: contract-format/a-cases-file-lists-exam-cases-as-edits-to-the-governed-code-or (an added file must match a `governs` glob). */
async function checkUngovernedFixDropped(): Promise<void> {
  const seen = await verifyFix({ fix: UNGOVERNED_FIX });

  assert.deepEqual(seen, [[{ label: 'returns undefined', line: 1, path: 'src/refunds.ts' }], []]);
}

void describe('verifying a fix', () => {
  void it('runs the failing check again with the governed files and the files the fix adds', async () => await checkAddedFileListed());
  void it('drops a fix that adds a file no governs glob matches, without running the check', async () => await checkUngovernedFixDropped());
});
