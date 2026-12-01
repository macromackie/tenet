/** The order and the parallelism of the decision pipeline across contracts. */
import { strict as assert } from 'node:assert';
import { performance } from 'node:perf_hooks';
import { describe, it, type TestContext } from 'node:test';
import { decideContracts, type Selected } from '../../jobs/index.mts';
import type { Contract } from '../../protocol/index.mts';
import { buildCheckRequest, buildProject, openTestPorts } from './support/index.mts';

const SLEEP_MS = 1_500;
const SLOW = { body: 'sleep 1.5\n', name: 'slow.sh' };
const FAST = { body: 'exit 0\n', name: 'fast.sh' };

/** Input of `decideAll`. */
type DecideAllInput = { readonly contracts: readonly Contract[]; readonly root: string };

/** The clause events in the order they came, and how long the job took. */
type Timed = { readonly ms: number; readonly order: readonly string[] };

/** Input of `listReversed`. */
type ListReversedInput = { readonly contract: Contract };

/** The contract's clause ids, listed in reverse, so document order must come from the pipeline. */
function listReversed({ contract }: ListReversedInput): Selected {
  const ids = contract.clauses.map((clause) => clause.id);

  return { contract, ids: ids.toReversed() };
}

/** Decides every clause of the contracts in one project. */
async function decideAll({ contracts, root }: DecideAllInput): Promise<Timed> {
  const selected = contracts.map((contract) => listReversed({ contract }));
  const pairs = selected.map(({ contract, ids }) => [contract.name, ids] as const);
  // ast-grep-ignore: object-from-entries-typescript -- The payload keeps its clauses as a plain object.
  const clauses = Object.fromEntries(pairs);
  const request = buildCheckRequest({ contracts, payload: { base: null, changed: [], clauses }, root });
  const { events, ports } = openTestPorts({ request });
  const started = performance.now();

  await decideContracts({ ports, selected });

  const order = events.flatMap((event) => {
    if (event.event !== 'clause') {
      return [];
    }

    return [`${event.contract}/${event.clause}`];
  });

  return { ms: performance.now() - started, order };
}

async function checkResultsComeInContractOrder(context: TestContext): Promise<void> {
  const slow = await buildProject({ clauses: [{ checks: [SLOW], id: 'a' }, { checks: [FAST], id: 'b' }], context, files: {}, name: 'slow' });
  const fast = await buildProject({ clauses: [{ checks: [FAST], id: 'c' }], context, files: {}, name: 'fast', root: slow.root });
  const { order } = await decideAll({ contracts: [slow.contract, fast.contract], root: slow.root });

  assert.deepEqual(order, ['slow/a', 'slow/b', 'fast/c']);
}

async function checkChecksOfOneContractRun(context: TestContext): Promise<void> {
  const one = await buildProject({ clauses: [{ checks: [SLOW], id: 'a' }, { checks: [SLOW], id: 'b' }], context, files: {}, name: 'one' });
  const left = await buildProject({ clauses: [{ checks: [SLOW], id: 'c' }], context, files: {}, name: 'left', root: one.root });
  const right = await buildProject({ clauses: [{ checks: [SLOW], id: 'd' }], context, files: {}, name: 'right', root: one.root });
  const serial = await decideAll({ contracts: [one.contract], root: one.root });
  const parallel = await decideAll({ contracts: [left.contract, right.contract], root: one.root });

  const serialNote = `one contract took ${String(serial.ms)} ms`;
  const parallelNote = `two contracts took ${String(parallel.ms)} ms`;

  assert.ok(serial.ms >= 2 * SLEEP_MS, serialNote);
  assert.ok(parallel.ms < 2 * SLEEP_MS, parallelNote);
}

void describe('decide order', () => {
  // Clause keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit
  // Clause sandbox/checks-of-one-contract-run-one-after-another-and-different-contracts
  void it('results come in contract order then document order, whatever order the work finishes in', async (context) => await checkResultsComeInContractOrder(context));
  // Clause sandbox/checks-of-one-contract-run-one-after-another-and-different-contracts
  void it('the checks of one contract run one after another, and different contracts run in parallel', async (context) => await checkChecksOfOneContractRun(context));
});
