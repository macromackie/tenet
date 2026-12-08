/** Checking whether a job request may call a model (only script-only `check` jobs withhold the model key). */
import type { Contract } from '../contracts/index.mts';
import type { ClauseSelection, Request } from '../protocol/index.mts';

/** Input of `canCallModel`. */
type CanCallModelInput = Readonly<{ request: Request }>;

type IsSettledByScriptInput = Readonly<{ contracts: readonly Contract[]; selection: ClauseSelection }>;

function isSettledByScript({ contracts, selection }: IsSettledByScriptInput): boolean {
  const entries = Object.entries(selection);

  return entries.every(([name, ids]) => {
    const contract = contracts.find((found) => found.name === name);
    const clauses = contract?.receipt?.clauses;

    if (clauses === undefined) {
      return false;
    }

    return ids.every((id) => clauses[id]?.settled_by === 'script');
  });
}

/**
 * Tells whether a job may call a model. Only a `check` job whose every selected clause is settled by `script` needs
 * no model key.
 */
export function canCallModel({ request }: CanCallModelInput): boolean {
  if (request.job === 'check') {
    return !isSettledByScript({ contracts: request.contracts, selection: request.payload.clauses });
  }

  return true;
}
