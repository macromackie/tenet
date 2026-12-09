/** Tests for check-file hash scoping during sharpen re-examination. */

import { strict as assert } from 'node:assert';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { runContractExams } from 'tenet/jobs';
import type { Event, ProposedCheck } from 'tenet/protocol';
import { buildCases, buildExamineRequest, buildProject, type CheckSpec, type FakeScript, type KeeperSharpenInput, openTestPorts } from './support/index.mts';

const GOOD = { body: "grep -q '^ok' src/value.txt\n", name: 'good.sh' } as const satisfies CheckSpec;
const SIBLING = { body: "grep -q '^ok' src/value.txt\n", name: 'b-helper.sh' } as const satisfies CheckSpec;
const CASES = buildCases({ clause: 'b' });

type BuildWriterInput = { readonly folder: string };

type RunSecondClauseInput = {
  readonly buildListChecks: (input: BuildWriterInput) => NonNullable<FakeScript['listChecks']>;
  readonly context: TestContext;
};

function readReceiptClauses(events: readonly Event[]): readonly string[] {
  return events.flatMap((event) => {
    if (event.event !== 'receipt') {
      return [];
    }

    return [event.clause];
  });
}

async function runSecondClauseExam({ buildListChecks, context }: RunSecondClauseInput): Promise<Readonly<{ receipts: readonly string[]; sharpens: number }>> {
  const { contract, root } = await buildProject({
    clauses: [{ checks: [GOOD], id: 'a' }, { hasExam: false, id: 'b' }, { id: 'c', settledBy: 'reading' }],
    context,
    files: { 'src/value.txt': 'ok\n' },
  });

  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { money: ['b'] }, sharpen: true }, root });
  const folder = join(root, contract.dir, 'assets/checks');
  const listChecks = buildListChecks({ folder });
  const opened = openTestPorts({ request, script: { cases: CASES, listChecks } });

  await runContractExams({ feedback: [], listedFirst: [], ports: opened.ports, selected: [{ contract, ids: ['b'] }], shouldSharpen: true });

  return { receipts: readReceiptClauses(opened.events), sharpens: opened.calls.sharpen.length };
}

/** A sharpen that writes an unrelated sibling check file for clause `b`. */
function buildSiblingWriter({ folder }: BuildWriterInput): NonNullable<FakeScript['listChecks']> {
  return async function listSiblingCheck({ clauses }: KeeperSharpenInput): Promise<readonly ProposedCheck[]> {
    if (!clauses.includes('b')) {
      return [];
    }

    const targetPath = join(folder, SIBLING.name);

    await writeFile(targetPath, SIBLING.body);

    return [{ clause: 'b', files: [`checks/${SIBLING.name}`], run: ['/bin/sh', `{assets}/checks/${SIBLING.name}`] }];
  };
}

/** A sharpen that rewrites `good.sh` (a file clause `a` actually uses), so `a` must be re-examined. */
function buildSharedFileWriter({ folder }: BuildWriterInput): NonNullable<FakeScript['listChecks']> {
  return async function listEditedGood({ clauses }: KeeperSharpenInput): Promise<readonly ProposedCheck[]> {
    if (!clauses.includes('b')) {
      return [];
    }

    const targetPath = join(folder, GOOD.name);

    await writeFile(targetPath, `${GOOD.body}# revised\n`);

    return [{ clause: 'b', files: [`checks/${GOOD.name}`], run: ['/bin/sh', `{assets}/checks/${GOOD.name}`] }];
  };
}

async function checkUnrelatedSiblingDoesNotTriggerReexam(context: TestContext): Promise<void> {
  const seen = await runSecondClauseExam({ buildListChecks: buildSiblingWriter, context });

  assert.deepEqual(seen, { receipts: ['b'], sharpens: 1 });
}

async function checkSharedFileEditTriggersAffectedReexam(context: TestContext): Promise<void> {
  const seen = await runSecondClauseExam({ buildListChecks: buildSharedFileWriter, context });

  assert.deepEqual(seen, { receipts: ['b', 'a'], sharpens: 1 });
}

void describe('examine check file scoping', () => {
  void it('writing an unrelated sibling check file does not trigger cascading re-examination of other clauses', async (context) => await checkUnrelatedSiblingDoesNotTriggerReexam(context));
  void it('modifying a shared check file re-examines only the affected clauses', async (context) => await checkSharedFileEditTriggersAffectedReexam(context));
});
