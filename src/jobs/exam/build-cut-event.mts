/** The report of a clause whose exam was cut short or never started. */
import type { Event, Reason } from '../../protocol/index.mts';

/** Input of `buildCutEvent`. */
type BuildCutEventInput = { readonly clause: string; readonly contract: string; readonly reason: Reason };

/** The clause `unverified` with the reason its exam was cut short or never started, decided by nothing. */
export function buildCutEvent({ clause, contract, reason }: BuildCutEventInput): Event {
  return { by: 'none', clause, contract, cost_usd: 0, event: 'clause', findings: [], reason, state: 'unverified' };
}
