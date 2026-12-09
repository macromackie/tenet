/** The order and the parallelism of the decision pipeline across contracts. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Deferred, Effect } from 'effect';
import { decideContracts, type Selected } from 'tenet/jobs';
import type { Contract, Isolated, RunIsolated } from 'tenet/protocol';
import { buildCheckRequest, buildProject, openTestPorts } from './support/index.mts';

const SLOW = { body: 'exit 0\n', name: 'slow.sh' };
const FAST = { body: 'exit 0\n', name: 'fast.sh' };
const PASSING: Isolated = { ended: 'exit', exit: 0, ms: 0, output: '', truncated: false };
const OPEN_GATE = Effect.succeed(true as const);
const BARRIER_TIMEOUT_MS = 2_000;
const SERIAL_HOLD_MS = 10;

/** Input of `decideAll`. */
type DecideAllInput = { readonly contracts: readonly Contract[]; readonly root: string; readonly runIsolated: RunIsolated };

/** Input of `listReversed`. */
type ListReversedInput = { readonly contract: Contract };

/** The contract's clause ids, listed in reverse, so document order must come from the pipeline. */
function listReversed({ contract }: ListReversedInput): Selected {
  const ids = contract.clauses.map((clause) => clause.id);

  return { contract, ids: ids.toReversed() };
}

/** Decides every clause of the contracts in one project, returning emitted `contract/clause` order. */
async function decideAll({ contracts, root, runIsolated }: DecideAllInput): Promise<readonly string[]> {
  const selected = contracts.map((contract) => listReversed({ contract }));
  const pairs = selected.map(({ contract, ids }) => [contract.name, ids] as const);
  // ast-grep-ignore: object-from-entries-typescript -- CheckPayload.clauses is a plain JSON Record<string, readonly string[]>.
  const clauses = Object.fromEntries(pairs);
  const request = buildCheckRequest({ contracts, payload: { base: null, changed: [], clauses }, root });
  const { events, ports } = openTestPorts({ request, runIsolated });

  await decideContracts({ ports, selected });

  return events.flatMap((event) => {
    if (event.event !== 'clause') {
      return [];
    }

    return [`${event.contract}/${event.clause}`];
  });
}

/** A fake sandbox where `slow.sh` blocks until `fast.sh` finishes, forcing out-of-order completion. */
function buildOutOfOrderSandbox(): RunIsolated {
  const releaseSlow = Deferred.makeUnsafe<true>();

  return async function runIsolated({ argv }) {
    const isSlow = argv.some((part) => part.endsWith('slow.sh'));

    if (isSlow) {
      const release = Deferred.await(releaseSlow);
      const waiting = Effect.timeout(release, BARRIER_TIMEOUT_MS);

      await Effect.runPromise(waiting);
    } else {
      Deferred.doneUnsafe(releaseSlow, OPEN_GATE);
    }

    return PASSING;
  };
}

/** Input of `buildConcurrencyProbe`. */
type BuildConcurrencyProbeInput = { readonly barrierAt: number };

/** A fake sandbox that tracks peak simultaneous check runs and synchronizes `barrierAt` concurrent callers. */
type ConcurrencyProbe = { readonly readPeak: () => number; readonly runIsolated: RunIsolated };

function buildConcurrencyProbe({ barrierAt }: BuildConcurrencyProbeInput): ConcurrencyProbe {
  const barrier = Deferred.makeUnsafe<true>();
  let inFlight = 0;
  let peak = 0;

  async function waitTurn(): Promise<void> {
    if (barrierAt <= 1) {
      const pause = Effect.sleep(SERIAL_HOLD_MS);

      await Effect.runPromise(pause);

      return;
    }

    if (inFlight >= barrierAt) {
      Deferred.doneUnsafe(barrier, OPEN_GATE);
    }

    const opened = Deferred.await(barrier);
    const waiting = Effect.timeout(opened, BARRIER_TIMEOUT_MS);

    await Effect.runPromise(waiting);
  }

  async function runIsolated(): Promise<Isolated> {
    inFlight += 1;
    peak = Math.max(peak, inFlight);

    try {
      await waitTurn();
    } finally {
      inFlight -= 1;
    }

    return PASSING;
  }

  function readPeak(): number {
    return peak;
  }

  return { readPeak, runIsolated };
}

async function checkResultsComeInContractOrder(context: TestContext): Promise<void> {
  const slow = await buildProject({ clauses: [{ checks: [SLOW], id: 'a' }, { checks: [FAST], id: 'b' }], context, files: {}, name: 'slow' });
  const fast = await buildProject({ clauses: [{ checks: [FAST], id: 'c' }], context, files: {}, name: 'fast', root: slow.root });
  const runIsolated = buildOutOfOrderSandbox();
  const order = await decideAll({ contracts: [slow.contract, fast.contract], root: slow.root, runIsolated });

  assert.deepEqual(order, ['slow/a', 'slow/b', 'fast/c']);
}

async function checkChecksOfOneContractRun(context: TestContext): Promise<void> {
  const one = await buildProject({ clauses: [{ checks: [SLOW], id: 'a' }, { checks: [SLOW], id: 'b' }], context, files: {}, name: 'one' });
  const left = await buildProject({ clauses: [{ checks: [SLOW], id: 'c' }], context, files: {}, name: 'left', root: one.root });
  const right = await buildProject({ clauses: [{ checks: [SLOW], id: 'd' }], context, files: {}, name: 'right', root: one.root });
  const serial = buildConcurrencyProbe({ barrierAt: 1 });
  const parallel = buildConcurrencyProbe({ barrierAt: 2 });

  await decideAll({ contracts: [one.contract], root: one.root, runIsolated: serial.runIsolated });
  await decideAll({ contracts: [left.contract, right.contract], root: one.root, runIsolated: parallel.runIsolated });

  const serialPeak = serial.readPeak();
  const parallelPeak = parallel.readPeak();

  assert.deepEqual([serialPeak, parallelPeak], [1, 2]);
}

void describe('decide order', () => {
  // Clause keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit
  // Clause sandbox/checks-of-one-contract-run-one-after-another-and-different-contracts
  void it('results come in contract order then document order, whatever order the work finishes in', async (context) => await checkResultsComeInContractOrder(context));
  // Clause sandbox/checks-of-one-contract-run-one-after-another-and-different-contracts
  void it('the checks of one contract run one after another, and different contracts run in parallel', async (context) => await checkChecksOfOneContractRun(context));
});
