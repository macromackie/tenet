/** Tests for soft wrap-up and hard-stop deadlines from `--time-limit`. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option } from 'effect';
import { createTimeBudget } from 'tenet/jobs';

const START_MS = 1_000_000;
const BEFORE_WRAP_MS = 77_999;
const HARD_LIMIT_MS = 95_000;
const LIMIT_SECONDS = 100;

class FakeClock {
  readonly #slot: number[] = [START_MS];

  readNow(): number {
    return this.#slot[0] ?? START_MS;
  }

  setNow(valueMs: number): void {
    this.#slot.splice(0, 1, valueMs);
  }
}

function checkUnboundedTimeBudget(): void {
  const none = Option.none<number>();
  const budget = createTimeBudget({ timeLimitSeconds: none });
  const isWrapUp = budget.isWrapUp();
  const hardLimit = budget.readHardLimitMs();
  const hasNone = Option.isNone(hardLimit);

  assert.equal(isWrapUp, false);
  assert.equal(hasNone, true);
}

type CheckWrapTransitionInput = Readonly<{ budget: ReturnType<typeof createTimeBudget>; clock: FakeClock }>;

function checkWrapTransition({ budget, clock }: CheckWrapTransitionInput): void {
  clock.setNow(START_MS + BEFORE_WRAP_MS);

  const beforeWrap = budget.isWrapUp();

  assert.equal(beforeWrap, false);

  clock.setNow(START_MS + BEFORE_WRAP_MS + 1);

  const atWrap = budget.isWrapUp();

  assert.equal(atWrap, true);
}

function checkFiniteTimeBudget(): void {
  const clock = new FakeClock();

  function readNow(): number {
    return clock.readNow();
  }

  const limit = Option.some(LIMIT_SECONDS);
  const budget = createTimeBudget({ readNow, startedMs: START_MS, timeLimitSeconds: limit });
  const expectedHard = Option.some(HARD_LIMIT_MS);
  const actualHard = budget.readHardLimitMs();
  const initialWrap = budget.isWrapUp();

  assert.equal(initialWrap, false);
  assert.deepEqual(actualHard, expectedHard);
  checkWrapTransition({ budget, clock });
}

void describe('time budget', () => {
  void it('never wraps up or sets a hard limit when no time limit is given', () => checkUnboundedTimeBudget());
  void it('enters wrap-up at 78% of the time limit and schedules hard stop at 95%', () => checkFiniteTimeBudget());
});
