/** A pack contract is examined from what the pack shipped while it is unedited, and like any other once it is edited. */
import { strict as assert } from 'node:assert';
import { rm } from 'node:fs/promises';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { hashBytes, readContractPath } from '../../cases/index.mts';
import { runContractExams } from '../../jobs/index.mts';
import type { Contract, Event, ProposedCheck } from '../../protocol/index.mts';
import { buildCases, buildExamineRequest, buildProject, type CheckSpec, openTestPorts, type TestPorts } from './support/index.mts';

const CLAUSE = 'money';
const GOOD = { body: "grep -q '^ok' src/value.txt\n", name: 'good.sh' } as const satisfies CheckSpec;
const STRICT = { body: 'grep -qx ok src/value.txt\n', name: 'strict.sh' } as const satisfies CheckSpec;
const PACK = { name: 'typescript', version: '1' } as const;

/** Whether the project changed the `CONTRACT.md` the pack shipped. */
type Copy = 'edited' | 'unedited';

/** Input of `buildPackProject`. `cases` says whether the pack shipped current cases for the clause. */
type BuildPackProjectInput = { readonly context: TestContext; readonly copy: Copy; readonly hasCases: boolean };

/** A built project with the pack contract a test examines. */
type Project = { readonly contract: Contract; readonly root: string };

/** Input of `readShippedHash`. */
type ReadShippedHashInput = { readonly copy: Copy; readonly document: string };

/** The hash the receipt records of the document the pack shipped: this one unless the project edited it. */
function readShippedHash({ copy, document }: ReadShippedHashInput): string {
  const shipped = Option.liftPredicate(`${document}\nShipped by the pack.\n`, () => copy === 'edited');
  const text = Option.getOrElse(shipped, () => document);
  const bytes = Buffer.from(text);

  return hashBytes({ bytes });
}

/** A project whose one clause the pack settles by the good check. The receipt records the hash of the shipped document. */
async function buildPackProject({ hasCases, context, copy }: BuildPackProjectInput): Promise<Project> {
  const built = await buildProject({ clauses: [{ checks: [GOOD, STRICT], id: CLAUSE }], context, files: { 'src/value.txt': 'ok\n' } });
  const document = readShippedHash({ copy, document: built.contract.document });
  const written = Option.fromNullOr(built.contract.receipt);
  const receipt = Option.getOrThrow(written);
  const folder = readContractPath({ contract: built.contract, path: 'assets/cases', root: built.root });

  if (!hasCases) {
    await rm(folder, { force: true, recursive: true });
  }

  return { contract: { ...built.contract, pack: `${PACK.name}@${PACK.version}`, receipt: { ...receipt, pack: { ...PACK, document } } }, root: built.root };
}

/** Proposes the strict check, a false alarm on the padded case. */
function listStrict(): readonly ProposedCheck[] {
  return [{ clause: CLAUSE, files: [`checks/${STRICT.name}`], run: ['/bin/sh', `{assets}/checks/${STRICT.name}`] }];
}

/** Input of `runExam`. */
type RunExamInput = Project;

/** Examines the clause with sharpening. */
async function runExam({ contract, root }: RunExamInput): Promise<TestPorts> {
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { money: [CLAUSE] }, sharpen: true }, root });
  const cases = buildCases({ clause: CLAUSE });
  const opened = openTestPorts({ request, script: { cases, listChecks: listStrict } });

  await runContractExams({ feedback: [], listedFirst: [], ports: opened.ports, selected: [{ contract, ids: [CLAUSE] }], shouldSharpen: true });

  return opened;
}

/** The kind of each event, and the listed runs of the receipt entry. */
function readSeen(events: readonly Event[]): readonly (readonly unknown[])[] {
  return events.map((event) => {
    if (event.event === 'receipt') {
      return [event.event, event.entry.checks.map((check) => check.run)];
    }

    return [event.event];
  });
}

/** Input of `runPackExam`. */
type RunPackExamInput = BuildPackProjectInput;

/** What the fakes were asked and what the exam emitted. */
async function runPackExam(input: RunPackExamInput): Promise<readonly unknown[]> {
  const project = await buildPackProject(input);
  const { calls, events } = await runExam(project);
  const seen = readSeen(events);

  return [calls.sharpen.length, calls.writeCases.length, seen];
}

const GOOD_RUN = ['/bin/sh', '{assets}/checks/good.sh'] as const;

async function checkUneditedPackContractWithoutShipped(context: TestContext): Promise<void> {
  const seen = await runPackExam({ context, copy: 'unedited', hasCases: false });

  assert.deepEqual(seen, [0, 0, [['progress']]]);
}

async function checkUneditedPackContractIsExamined(context: TestContext): Promise<void> {
  const seen = await runPackExam({ context, copy: 'unedited', hasCases: true });

  assert.deepEqual(seen, [0, 0, [['receipt', [GOOD_RUN]]]]);
}

async function checkEditedPackContractIsProject(context: TestContext): Promise<void> {
  const seen = await runPackExam({ context, copy: 'edited', hasCases: false });

  assert.deepEqual(seen, [1, 1, [['wrote'], ['wrote'], ['receipt', [GOOD_RUN]]]]);
}

void describe('exam pack', () => {
  // Clause gate/the-examiner-model-is-never-the-keeper-s-model
  void it('an unedited pack contract without shipped cases is never sent to the examiner', async (context) => await checkUneditedPackContractWithoutShipped(context));
  // Clause packs/sync-replaces-a-synced-contract-s-contract-md-checks-cases-and-receipt-and
  void it('an unedited pack contract is examined on its shipped cases and listed checks, and its keeper never sharpens', async (context) => await checkUneditedPackContractIsExamined(context));
  // Clause packs/a-synced-contract-md-that-was-edited-by-hand-is-never-replaced-and-its
  void it('an edited pack contract is the project\'s own: its cases are written and its keeper sharpens', async (context) => await checkEditedPackContractIsProject(context));
});
