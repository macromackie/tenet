/** A contract with the receipt entries a job emitted for it. */
import type { Contract, Event, ReceiptEntry } from '../../protocol/index.mts';

/** Input of `applyReceipts`. `events` may hold events of other contracts, which are left out. */
type ApplyReceiptsInput = { readonly contract: Contract; readonly events: readonly Event[] };

/** The contract with the receipt the job left: each of its clauses' newest emitted entry wins. */
export function applyReceipts({ contract, events }: ApplyReceiptsInput): Contract {
  const emitted = events.flatMap((event): readonly (readonly [string, ReceiptEntry])[] => {
    if (event.event !== 'receipt' || event.contract !== contract.name) {
      return [];
    }

    return [[event.clause, event.entry]];
  });

  const given = Object.entries(contract.receipt?.clauses ?? {});
  // ast-grep-ignore: object-from-entries-typescript -- The receipt format keeps its clauses as a plain object.
  const clauses = Object.fromEntries([...given, ...emitted]);

  return { ...contract, receipt: { ...contract.receipt, clauses, contract: contract.name, schema: 'tenet.receipt/1' } };
}
