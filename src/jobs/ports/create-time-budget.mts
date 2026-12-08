/** Soft wrap-up and hard-stop deadlines derived from `--time-limit <seconds>`. */
import { Option } from 'effect';

/** Fraction of the time limit after which Tenet stops starting new pieces or exams and finishes in-flight work. */
const WRAP_UP_SHARE = 0.78;

/** Fraction of the time limit after which Tenet triggers a clean internal stop to flush its report before SIGINT. */
const HARD_STOP_SHARE = 0.95;

const MS_PER_SECOND = 1_000;

/** Input of `createTimeBudget`. */
type CreateTimeBudgetInput = Readonly<{
  readNow?: () => number;
  startedMs?: number;
  timeLimitSeconds: Option.Option<number>;
}>;

/** Time budget queries for one job invocation. */
type TimeBudget = Readonly<{
  isWrapUp: () => boolean;
  readHardLimitMs: () => Option.Option<number>;
}>;

type BuildFiniteInput = Readonly<{ readNow: () => number; seconds: number; startedMs: number }>;

function isNeverWrapUp(): boolean {
  return false;
}

function readNoHardLimit(): Option.Option<number> {
  return Option.none();
}

function buildUnboundedBudget(): TimeBudget {
  return { isWrapUp: isNeverWrapUp, readHardLimitMs: readNoHardLimit };
}

function buildFiniteBudget({ readNow, seconds, startedMs }: BuildFiniteInput): TimeBudget {
  const limitMs = seconds * MS_PER_SECOND;
  const wrapUpAtMs = startedMs + Math.round(limitMs * WRAP_UP_SHARE);
  const roundedHardMs = Math.round(limitMs * HARD_STOP_SHARE);
  const hardLimitMs = Math.max(1, roundedHardMs);

  function isWrapUp(): boolean {
    return readNow() >= wrapUpAtMs;
  }

  function readHardLimitMs(): Option.Option<number> {
    return Option.some(hardLimitMs);
  }

  return { isWrapUp, readHardLimitMs };
}

/** Creates soft wrap-up and hard-stop deadlines for a job, or an unbounded budget when no limit is set. */
export function createTimeBudget({ readNow = Date.now, startedMs = readNow(), timeLimitSeconds }: CreateTimeBudgetInput): TimeBudget {
  if (Option.isNone(timeLimitSeconds)) {
    return buildUnboundedBudget();
  }

  const seconds = timeLimitSeconds.value;

  if (!Number.isFinite(seconds) || seconds <= 0) {
    return buildUnboundedBudget();
  }

  return buildFiniteBudget({ readNow, seconds, startedMs });
}
