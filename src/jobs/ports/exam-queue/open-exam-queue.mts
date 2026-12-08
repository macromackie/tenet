/** The job's one queue of clause exams: each clause starts in its turn, and only while the budget left covers it. */
import { Deferred, Effect, Option, Result } from 'effect';
import type { Clause } from '../../../protocol/index.mts';
import type { AdmitExamInput, Budget, ExamPlace, Refusal, ReserveExams, ReserveExamsInput } from './types.mts';

/** Before any clause has finished, this many clauses may be in flight whatever the budget. */
const FIRST_CLAUSES = 4;

/** Before any clause has finished, more clauses may start while the budget left covers each at this many dollars. */
const FIRST_CLAUSE_USD = 0.5;

/** What the queue does with the clause at its head: start it, keep it waiting, or refuse it. */
type Step = 'start' | 'wait' | Refusal;

/** A place in the queue: what tells its clause to start, with none, or why it may not. */
type Place = { readonly turn: Deferred.Deferred<Option.Option<Refusal>> };

/** Input of `admit`. */
type AdmitInput<Value> = { readonly input: AdmitExamInput<Value>; readonly place: Place };

/** What tells a clause that it may start. */
const NO_REFUSAL = Option.none<Refusal>();

/** The answer to a clause that may start. */
const STARTED = Effect.succeed(NO_REFUSAL);

/** Input of `waitForTurn`. */
type WaitForTurnInput = { readonly place: Place };

/** Input of `answer`. `step` is what the queue does with the place's clause, which never waits by then. */
type AnswerInput = { readonly place: Place; readonly step: Exclude<Step, 'wait'> };

/** Input of `release`. */
type ReleaseInput = { readonly isFinished: boolean };

/** Input of `decideOnBudget`. */
type DecideOnBudgetInput = { readonly budget: Budget };

/** The clauses in flight and finished, and what the run had spent when its first clause started. */
type Counts = { finished: number; inFlight: number; startSpentUsd: Option.Option<number> };

/** Input of `decideFirstStep`. */
type DecideFirstStepInput = DecideOnBudgetInput & Pick<Counts, 'inFlight'>;

/** Input of `decideLaterStep`. */
type DecideLaterStepInput = DecideOnBudgetInput & Counts;

/** Input of `readExpectedUsd`. */
type ReadExpectedUsdInput = Omit<DecideLaterStepInput, 'inFlight'>;

/**
 * Before any clause has finished, nothing says what one costs: a clause starts while fewer than `FIRST_CLAUSES` are in
 * flight, or while the budget left covers the clauses in flight and it at `FIRST_CLAUSE_USD` each.
 */
function decideFirstStep({ budget, inFlight }: DecideFirstStepInput): Step {
  if (inFlight < FIRST_CLAUSES || budget.readLeftUsd() > (inFlight + 1) * FIRST_CLAUSE_USD) {
    return 'start';
  }

  return 'wait';
}

/**
 * The expected cost of one clause: what the run spent since its first clause started, divided by the clauses that
 * finished. The spend of the clauses still in flight counts too, so the estimate errs on the high side.
 */
function readExpectedUsd({ budget, finished, startSpentUsd }: ReadExpectedUsdInput): number {
  const since = budget.readSpentUsd() - Option.getOrElse(startSpentUsd, () => 0);

  return since / finished;
}

/**
 * Once a clause has finished, a clause starts only while the budget left is more than the clauses in flight, and it,
 * times the expected cost of one. With none in flight nothing can change that, so the clause is refused.
 */
function decideLaterStep(input: DecideLaterStepInput): Step {
  const expected = readExpectedUsd(input);

  if (input.budget.readLeftUsd() > (input.inFlight + 1) * expected) {
    return 'start';
  }

  if (input.inFlight === 0) {
    return 'budget';
  }

  return 'wait';
}

/** Input of `openExamQueue`. Without a budget every clause starts at once. `signal` aborts when the job is cancelled. */
type OpenExamQueueInput = { readonly budget: Option.Option<Budget>; readonly signal: AbortSignal };

/** The queue: its places in order, and the clauses in flight and finished. */
class ExamQueue {
  readonly #askedPlaces = new Set<Place>();
  readonly #budget: Option.Option<Budget>;
  readonly #places: Place[] = [];
  readonly #signal: AbortSignal;
  readonly #state: Counts = { finished: 0, inFlight: 0, startSpentUsd: Option.none() };

  constructor({ budget, signal }: OpenExamQueueInput) {
    this.#budget = budget;
    this.#signal = signal;

    signal.addEventListener('abort', () => {
      this.#advance();
    });
  }

  /** Waits for the place's turn, then runs the exam, unless the budget or a cancel refuses it. */
  async admit<Value>({ input, place }: AdmitInput<Value>): Promise<Result.Result<Value, Refusal>> {
    const refusal = await this.#waitForTurn({ place });

    if (Option.isSome(refusal)) {
      return Result.fail(refusal.value);
    }

    const value = await input.run();
    const isFinished = input.isFinished(value);

    this.#release({ isFinished });

    return Result.succeed(value);
  }

  /** Takes a place at the end of the queue. */
  reserve(): Place {
    const turn = Deferred.makeUnsafe<Option.Option<Refusal>>();
    const place: Place = { turn };

    this.#places.push(place);

    return place;
  }

  /** Answers the places at the head of the queue whose clauses have asked, in order, until one has to wait. */
  #advance(): void {
    for (let head = this.#places[0]; head !== undefined && this.#askedPlaces.has(head); head = this.#places[0]) {
      const step = this.#decide();

      if (step === 'wait') {
        return;
      }

      this.#places.shift();
      this.#answer({ place: head, step });
    }
  }

  /** What to do with the clause at the head: a cancel refuses it, and without a budget it starts. */
  #decide(): Step {
    if (this.#signal.aborted) {
      return 'cancelled';
    }

    if (Option.isNone(this.#budget)) {
      return 'start';
    }

    return this.#decideOnBudget({ budget: this.#budget.value });
  }

  /** A spent budget refuses the clause. Otherwise the clauses that finished so far say whether it starts. */
  #decideOnBudget({ budget }: DecideOnBudgetInput): Step {
    if (budget.isSpent()) {
      return 'budget';
    }

    if (this.#state.finished === 0) {
      return decideFirstStep({ budget, inFlight: this.#state.inFlight });
    }

    return decideLaterStep({ budget, ...this.#state });
  }

  /** Counts a clause that ended in flight no more, and as finished when it was, then answers the next places. */
  #release({ isFinished }: ReleaseInput): void {
    this.#state.inFlight -= 1;

    if (isFinished) {
      this.#state.finished += 1;
    }

    this.#advance();
  }

  /** Tells the place's clause to start, counting it in flight, or why it may not. */
  #answer({ place, step }: AnswerInput): void {
    this.#askedPlaces.delete(place);

    if (step === 'start') {
      this.#start();
      Deferred.doneUnsafe(place.turn, STARTED);

      return;
    }

    const refusal = Option.some(step);
    const refused = Effect.succeed(refusal);

    Deferred.doneUnsafe(place.turn, refused);
  }

  /** Counts a clause that starts, and what the run had spent when the first one started. */
  #start(): void {
    this.#state.inFlight += 1;
    this.#state.startSpentUsd = Option.orElse(this.#state.startSpentUsd, () => Option.map(this.#budget, (budget) => budget.readSpentUsd()));
  }

  /**
   * Resolves with none once the place's turn has come and its clause may start, or with why it may not. The queue
   * answers after this wait is in place, so clauses answered together go on in their order in the queue.
   */
  async #waitForTurn({ place }: WaitForTurnInput): Promise<Option.Option<Refusal>> {
    const awaiting = Deferred.await(place.turn);
    const waiting = Effect.runPromise(awaiting);

    this.#askedPlaces.add(place);
    queueMicrotask(() => {
      this.#advance();
    });

    return await waiting;
  }
}

/**
 * Opens the job's one queue of clause exams. Clauses start in the order their places were taken. A clause that may not
 * start yet waits, and the ones after it wait behind it, so the clauses that start are always the first ones.
 */
export function openExamQueue(input: OpenExamQueueInput): ReserveExams {
  const queue = new ExamQueue(input);

  function reservePlace(clause: Clause): ExamPlace {
    const place = queue.reserve();

    async function admit<Value>(admitted: AdmitExamInput<Value>): Promise<Result.Result<Value, Refusal>> {
      return await queue.admit({ input: admitted, place });
    }

    return { admit, clause };
  }

  return function reserveExams({ clauses }: ReserveExamsInput): readonly ExamPlace[] {
    return clauses.map((clause) => reservePlace(clause));
  };
}
