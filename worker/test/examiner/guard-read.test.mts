/** The case writer's read guard, on the real read tool over a disposable project, as the examiner's model sees it. */
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Result } from 'effect';
import { createReadTool } from '../../agent/index.mts';
import { settle } from '../../cases/index.mts';
import { writeCases } from '../../examiner/index.mts';
import type { AgentInput, AgentOutcome, Clause, Contract, Settings } from '../../protocol/index.mts';
import { makeProject } from '../sandbox/index.mts';

/** The contract folder of the project. */
const CONTRACT_DIRECTORY = '.contracts/money';

/** The project files: source that mentions a check path, a check, and the receipt. */
const FILES = {
  [`${CONTRACT_DIRECTORY}/assets/checks/value.sh`]: 'grep -q ok src/value.txt\n',
  [`${CONTRACT_DIRECTORY}/assets/receipt.json`]: '{"value": "ok"}\n',
  'src/value.txt': `ok\n${CONTRACT_DIRECTORY}/assets/checks/value.sh: ok\n`,
} as const satisfies Readonly<Record<string, string>>;

/** The one clause the cases are written for. */
const CLAUSE = { id: 'the-value-is-ok', line: 5, prose: '', sentence: 'The value is ok.', source: { type: 'stated' } } as const satisfies Clause;

/** The contract whose checks and receipt the guard hides. */
const CONTRACT = {
  clauses: [CLAUSE],
  description: 'Money.',
  dir: CONTRACT_DIRECTORY,
  document: '',
  governed: ['src/value.txt'],
  governs: ['src/**'],
  kind: 'function',
  name: 'money',
  notes: null,
  pack: null,
  receipt: null,
  scope: '',
  title: 'Money',
} as const satisfies Contract;

/** Settings whose examiner and keeper differ, as the gate requires. */
const SETTINGS = { budget_usd: 1, models: { examiner: 'examiner-model', keeper: 'keeper-model', lead: 'lead-model' }, private: false } as const satisfies Settings;

/** The read calls the fake model makes, by name. */
const CALLS = {
  check: { path: `${CONTRACT_DIRECTORY}/assets/checks/value.sh` },
  file: { path: 'src/value.txt' },
  hiddenSearch: { glob: `${CONTRACT_DIRECTORY}/**`, pattern: 'grep' },
  listing: { glob: '**/*' },
  receipt: { glob: `${CONTRACT_DIRECTORY}/ASSETS/Receipt.json` },
  search: { pattern: 'ok' },
} as const;

/** Input of `callRead`. */
type CallReadInput = { readonly input: AgentInput; readonly toolArguments: unknown };

/** Calls the `read` tool the case writer was given, and returns its text or `refused` with its error's message. */
async function callRead({ toolArguments, input }: CallReadInput): Promise<string> {
  const read = input.tools.find((tool) => tool.name === 'read');

  async function runRead(): Promise<unknown> {
    return await read?.execute({ arguments: toolArguments });
  }

  const settled = await settle({ run: runRead });

  if (Result.isFailure(settled)) {
    return `refused: ${settled.failure.message}`;
  }

  const text = settled.success;

  assert.ok(typeof text === 'string', 'the read tool answers with text');

  return text;
}

/** The fake inspector: every case applies. */
async function inspectCase(): Promise<'applies'> {
  return await Promise.resolve('applies');
}

/** Input of `readAsExaminer`. */
type ReadAsExaminerInput = { readonly context: TestContext };

/** Runs `writeCases` with a fake model that makes every read call of `CALLS` and then submits nothing. */
async function readAsExaminer({ context }: ReadAsExaminerInput): Promise<ReadonlyMap<string, string>> {
  const root = await makeProject({ context, files: FILES });
  const stateDirectory = join(root, '.tenet');
  const read = createReadTool({ root, stateDirectory });
  const answers = new Map<string, string>();

  async function runAgent(input: AgentInput): Promise<AgentOutcome> {
    for (const [name, toolArguments] of Object.entries(CALLS)) {
      // oxlint-disable-next-line no-await-in-loop -- The calls are made in turn, as a model makes them.
      const answer = await callRead({ input, toolArguments });

      answers.set(name, answer);
    }

    return { costUsd: 0, failed: { kind: 'no_submission', message: 'the fake submits nothing' } };
  }

  await writeCases({ clause: CLAUSE, contract: CONTRACT, inspectCase, read, runAgent, settings: SETTINGS });

  return answers;
}

/** Input of `readSeen`. */
type ReadSeenInput = { readonly answers: ReadonlyMap<string, string> };

/** What the listing, the search and the file read showed of the hidden and the plain files. */
function readSeen({ answers }: ReadSeenInput): Readonly<Record<string, boolean>> {
  const listing = answers.get('listing') ?? '';
  const search = answers.get('search') ?? '';
  const file = answers.get('file') ?? '';
  const fileKeepsLine = file.includes(`${CONTRACT_DIRECTORY}/assets/checks/value.sh: ok`);
  const listsCheck = listing.includes('checks/value.sh');
  const listsReceipt = listing.includes('receipt.json');
  const listsSource = listing.includes('src/value.txt');
  const searchFindsCheck = search.split('\n').some((line) => line.startsWith(`${CONTRACT_DIRECTORY}/assets/checks/`));
  const searchFindsSource = search.includes('src/value.txt');

  return { fileKeepsLine, listsCheck, listsReceipt, listsSource, searchFindsCheck, searchFindsSource };
}

async function checkListingOrSearchDropsLines(context: TestContext): Promise<void> {
  const answers = await readAsExaminer({ context });
  const seen = readSeen({ answers });

  assert.deepEqual(
    seen,
    { fileKeepsLine: true, listsCheck: false, listsReceipt: false, listsSource: true, searchFindsCheck: false, searchFindsSource: true },
  );
}

async function checkReadOfHiddenPathIs(context: TestContext): Promise<void> {
  const answers = await readAsExaminer({ context });
  const refusals = ['check', 'receipt'].map((name) => answers.get(name)?.startsWith('refused') === true);
  const hiddenSearch = answers.get('hiddenSearch');

  assert.deepEqual({ hiddenSearch, refusals }, { hiddenSearch: 'no file matches', refusals: [true, true] });
}

void describe('guard read', () => {
  // Clause lead/the-examiner-writes-the-cases-for-a-clause-without-seeing-the-keeper-s-checks
  void it('a listing or a search drops the lines of hidden files, and a file read keeps lines that only name one', async (context) => await checkListingOrSearchDropsLines(context));
  // Clause lead/the-examiner-writes-the-cases-for-a-clause-without-seeing-the-keeper-s-checks
  void it('a read of a hidden path is refused whatever its case, and a search with only hidden matches says no file matches', async (context) => await checkReadOfHiddenPathIs(context));
});
