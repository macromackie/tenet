/** A private contract is examined, sharpened and checked the same wherever its state directory lies. */
import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { readContractPath } from '../../cases/index.mts';
import { decideContracts } from '../../jobs/index.mts';
import type { Contract, ProposedCheck, ReceiptEntry, State } from '../../protocol/index.mts';
import { buildCheckRequest, buildProject, type BuiltProject, openTestPorts, runSharpenExam } from './support/index.mts';

const CLAUSE = 'money';
const GOOD = { body: "grep -q '^ok' src/value.txt\n", name: 'good.sh' } as const;

/** Where the state directory lies. */
type Place = 'inside' | 'outside';

/** What one private run left: the check it listed, its verdict on good and on broken code, and the project's files. */
type Left = { readonly listed: readonly (readonly string[])[]; readonly project: readonly string[]; readonly states: readonly State[] };

/** Input of `openTemp`. */
type OpenTempInput = { readonly context: TestContext; readonly name: string };

/** A new temp folder, removed when the test ends. */
async function openTemp({ context, name }: OpenTempInput): Promise<string> {
  const system = tmpdir();
  const prefix = join(system, name);
  const made = await mkdtemp(prefix);

  context.after(async () => {
    await rm(made, { force: true, recursive: true });
  });

  return made;
}

/** Input of `openStateDirectory`. */
type OpenStateDirectoryInput = { readonly context: TestContext; readonly place: Place; readonly root: string };

/** The state directory: `.tenet/` of the project, or a new temp folder outside it. */
async function openStateDirectory({ context, place, root }: OpenStateDirectoryInput): Promise<string> {
  if (place === 'inside') {
    return join(root, '.tenet');
  }

  return await openTemp({ context, name: 'tenet-state-' });
}

/** Input of `runPrivateExam`. */
type RunPrivateExamInput = { readonly project: BuiltProject; readonly stateDirectory: string };

/** Examines the clause with a keeper that writes `GOOD` into its own folder and proposes it. Returns the new entry. */
async function runPrivateExam({ project, stateDirectory }: RunPrivateExamInput): Promise<ReceiptEntry> {
  const { contract, root } = project;
  const folder = readContractPath({ contract, path: 'assets/checks', root });

  async function writeAndPropose(): Promise<readonly ProposedCheck[]> {
    const path = join(folder, GOOD.name);

    await mkdir(folder, { recursive: true });

    await writeFile(path, GOOD.body);

    return [{ clause: CLAUSE, files: [`checks/${GOOD.name}`], run: ['/bin/sh', `{assets}/checks/${GOOD.name}`] }];
  }

  const events = await runSharpenExam({ clause: CLAUSE, listChecks: writeAndPropose, project, stateDirectory });
  const receipt = events.find((event) => event.event === 'receipt');

  assert.ok(receipt?.event === 'receipt');

  return receipt.entry;
}

/** Input of `checkPrivate`. */
type CheckPrivateInput = RunPrivateExamInput & { readonly contract: Contract; readonly value: string };

/** Checks the clause on the project with `value` in its value file, and returns its state. */
async function checkPrivate({ contract, project, stateDirectory, value }: CheckPrivateInput): Promise<State> {
  const { root } = project;

  const path = join(root, 'src/value.txt');

  await writeFile(path, `${value}\n`);

  const request = buildCheckRequest({ contracts: [contract], payload: { base: null, changed: [], clauses: { money: [CLAUSE] } }, root, stateDirectory });
  const { events, ports } = openTestPorts({ request });

  await decideContracts({ ports, selected: [{ contract, ids: [CLAUSE] }] });

  const verdict = events.find((event) => event.event === 'clause');

  assert.ok(verdict?.event === 'clause');

  return verdict.state;
}

/** Input of `runPrivate`. */
type RunPrivateInput = { readonly context: TestContext; readonly place: Place };

/** Sharpens the clause of a private contract, then checks it on good code and on broken code. */
async function runPrivate({ context, place }: RunPrivateInput): Promise<Left> {
  const root = await openTemp({ context, name: 'tenet-project-' });
  const stateDirectory = await openStateDirectory({ context, place, root });
  const project = await buildProject({ clauses: [{ hasExam: false, id: CLAUSE }], context, files: { 'src/value.txt': 'ok\n' }, root, stateDirectory });
  const entry = await runPrivateExam({ project, stateDirectory });
  const receipt = { clauses: { [CLAUSE]: entry }, contract: project.contract.name, schema: 'tenet.receipt/1' } as const;
  const contract = { ...project.contract, receipt };
  const holds = await checkPrivate({ contract, project, stateDirectory, value: 'ok' });
  const broken = await checkPrivate({ contract, project, stateDirectory, value: 'bad' });
  const files = await readdir(project.root);

  return { listed: entry.checks.map((check) => check.run), project: files.filter((name) => name !== '.tenet').toSorted(), states: [holds, broken] };
}

async function checkPrivateContractIsSharpenedAnd(context: TestContext): Promise<void> {
  const inside = await runPrivate({ context, place: 'inside' });
  const outside = await runPrivate({ context, place: 'outside' });
  const expected = { listed: [['/bin/sh', '{assets}/checks/good.sh']], project: ['src'], states: ['holds', 'violated'] };

  assert.deepEqual({ inside, outside }, { inside: expected, outside: expected });
}

void describe('private folder', () => {
  // Clause commands/private-keeps-every-tenet-file-under-the-state-directory-and
  // Clause contract-format/local-state-lives-in-the-state-directory-and-is-safe-to-delete
  void it('a private contract is sharpened and checked the same with the state directory inside or outside the project', async (context) => await checkPrivateContractIsSharpenedAnd(context));
});
