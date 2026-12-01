/** What the fixed suite says on today's code, run at most once per job. */
import { Option } from 'effect';
import type { RunIsolated, Settings, SuiteReport } from '../../../protocol/index.mts';
import { runSuite } from '../../../runner/index.mts';

/** Input of `openTodaySuite`. */
type OpenTodaySuiteInput = { readonly root: string; readonly runIsolated: RunIsolated; readonly settings: Settings };

/**
 * Returns a reader of the fixed suite's result on today's code. The suite runs in the sandbox on the first read and
 * never again, because the worker never changes project source. Without a suite the reader gives none.
 */
export function openTodaySuite({ root, runIsolated, settings }: OpenTodaySuiteInput): () => Promise<Option.Option<SuiteReport>> {
  const suite = Option.fromUndefinedOr(settings.fixed?.suite);
  const suiteRuns = new Map<string, Promise<Option.Option<SuiteReport>>>();

  async function runTodaySuite(): Promise<Option.Option<SuiteReport>> {
    if (Option.isNone(suite)) {
      return Option.none();
    }

    const ended = await runSuite({ root, runIsolated, suite: suite.value });

    return Option.some({ hasPassed: ended.hasPassed, output: ended.output });
  }

  return async function readSuite(): Promise<Option.Option<SuiteReport>> {
    const known = suiteRuns.get(root) ?? runTodaySuite();

    suiteRuns.set(root, known);

    return await known;
  };
}
