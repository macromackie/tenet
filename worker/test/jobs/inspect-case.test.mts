/** The gate's case inspector refuses a case that adds a file the contract does not govern. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import type { CaseStatus } from '../../gate/index.mts';
import type { Case } from '../../protocol/index.mts';
import { buildExamineRequest, buildProject, openTestPorts } from './support/index.mts';

/** Input of `inspectAdd`. `path` is the file the case's one edit adds. */
type InspectAddInput = { readonly context: TestContext; readonly path: string };

/** Inspects a bug case that adds `path` by an empty `find`, on a contract that governs `src/**`. */
async function inspectAdd({ context, path }: InspectAddInput): Promise<CaseStatus> {
  const { contract, root } = await buildProject({ clauses: [{ id: 'value' }], context, files: { 'src/value.txt': 'ok\n' } });
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { money: ['value'] }, sharpen: false }, root });
  const { ports } = openTestPorts({ request });
  const gate = ports.buildGate({ clause: 'value', contract });
  const added: Case = { edits: [{ find: '', path, replace: 'export const added = 1;\n' }], expected: 'violated', kind: 'bug', name: 'added', why: 'A new file.' };

  return await gate.inspectCase({ case: added });
}

/** Clause gate/the-gate-applies-a-case-to-a-copy-of-the-project-and-never-changes: an ungoverned add is stale. */
async function checkUngovernedStale(context: TestContext): Promise<void> {
  const status = await inspectAdd({ context, path: 'outside/new.ts' });

  assert.equal(status, 'stale');
}

/** Clause gate/the-gate-applies-a-case-to-a-copy-of-the-project-and-never-changes: a governed add applies. */
async function checkGovernedApplies(context: TestContext): Promise<void> {
  const status = await inspectAdd({ context, path: 'src/new.ts' });

  assert.equal(status, 'applies');
}

void describe('the case inspector of a job', () => {
  void it('finds a case stale when it adds a file the contract does not govern', async (context) => await checkUngovernedStale(context));
  void it('finds a case that adds a governed file applies', async (context) => await checkGovernedApplies(context));
});
