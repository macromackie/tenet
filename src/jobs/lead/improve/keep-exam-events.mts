/** Emitting an `improve` step's exam events and keeping the receipts they leave. */
import type { Contract, Event } from '../../../protocol/index.mts';
import { applyReceipts } from '../../exam/index.mts';
import type { LoopContext } from './loop-context.mts';

/** Input of `keepExamEvents`. */
type KeepExamEventsInput = { readonly context: LoopContext; readonly contract: Contract; readonly events: readonly Event[] };

/** Emits the exam events, and keeps the contract with the receipts they leave for the rest of the run. */
export function keepExamEvents({ context, contract, events }: KeepExamEventsInput): Contract {
  for (const event of events) {
    context.ports.emit(event);
  }

  const examined = applyReceipts({ contract, events });

  context.state.saveContract(examined);

  return examined;
}
