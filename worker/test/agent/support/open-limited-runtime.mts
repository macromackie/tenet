/** A real agent runtime on the local fake provider, with a limiter of slots. */
import { Option } from 'effect';
import { type AgentRuntime, createAgentRuntime, createLimiter, type Limiter } from '../../../agent/index.mts';
import { TEST_PRICES } from './constants.mts';
import { type FakeProvider, type FakeTurn, startFakeProvider } from './fake-provider.mts';
import { makeTempFolder } from './make-temp-folder.mts';

/** Input of `openLimitedRuntime`. `holdOn` is the text that makes the fake hold a request open, `turns` its answers. */
export type OpenLimitedRuntimeInput = { readonly holdOn: string; readonly maxJobs: number; readonly turns: readonly FakeTurn[] };

/** The fake, a runtime on it, and a limiter. */
export type LimitedRuntime = { readonly fake: FakeProvider; readonly limiter: Limiter; readonly runtime: AgentRuntime };

function ignoreCost(): void {
  // The tests look at outcomes, not costs.
}

/** Starts the fake that holds the requests whose body holds `holdOn`, a runtime on it, and a limiter of `maxJobs` slots. */
export async function openLimitedRuntime({ holdOn, maxJobs, turns }: OpenLimitedRuntimeInput): Promise<LimitedRuntime> {
  const fake = await startFakeProvider({ holdOn, prices: TEST_PRICES, turns });
  const stateDirectory = await makeTempFolder();
  const key = Option.some('test-key');
  const none = Option.none<string>();
  const runtime = createAgentRuntime({ baseUrl: fake.baseUrl, budgetUsd: 1, key, onCost: ignoreCost, record: none, replay: none, run: 'run-1', stateDirectory });
  const limiter = createLimiter({ maxJobs });

  return { fake, limiter, runtime };
}
