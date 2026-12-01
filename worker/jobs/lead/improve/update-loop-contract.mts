/** The maintain half of an `improve` round's draft step: a keeper whose code moved or whose clause changed updates. */
import { Option } from 'effect';
import { hashBytes } from '../../../cases/index.mts';
import type { AgentFailure, Contract, Maintenance } from '../../../protocol/index.mts';
import { runRewrittenExam } from '../../exam/index.mts';
import { readReadyKeeper } from '../../ports/index.mts';
import { keepExamEvents } from './keep-exam-events.mts';
import type { LoopContext } from './loop-context.mts';
import { runLoopMaintain } from './run-loop-maintain.mts';

/** Input of `updateLoopContract`. */
type UpdateLoopContractInput = { readonly context: LoopContext; readonly contract: Contract };

type ReadReasonInput = { readonly contract: Contract };

/**
 * Why the contract needs maintenance: its globs match no file, so the code moved, or a clause's sentence differs from
 * the one its receipt entry examined, so a clause changed. None when neither holds.
 */
function readReason({ contract }: ReadReasonInput): Option.Option<'clause_changed' | 'code_moved'> {
  if (contract.governed.length === 0) {
    return Option.some('code_moved');
  }

  const isChanged = contract.clauses.some((clause) => {
    const examined = contract.receipt?.clauses[clause.id]?.sentence;
    const bytes = Buffer.from(clause.sentence, 'utf-8');

    return examined !== undefined && examined !== hashBytes({ bytes });
  });

  if (isChanged) {
    return Option.some('clause_changed');
  }

  return Option.none();
}

type MoveContractInput = UpdateLoopContractInput & { readonly governs: readonly string[] };

/** Emits the keeper's proposed `governs` as a `set_governs` change and keeps the moved contract for the run. */
function moveContract({ context, contract, governs }: MoveContractInput): Contract {
  const moved = { ...contract, governs };

  context.ports.emit({ change: { set_governs: { governs } }, event: 'contract', name: contract.name });
  context.state.saveContract(moved);

  return moved;
}

/** Input of `moveMaintained`. `maintained` is what the keeper updated, or why it failed. */
type MoveMaintainedInput = UpdateLoopContractInput & { readonly maintained: AgentFailure | Maintenance };

/** The contract moved to the `governs` the keeper proposed, or as it is when it proposed none or failed. */
function moveMaintained({ context, contract, maintained }: MoveMaintainedInput): Contract {
  if ('kind' in maintained || maintained.governs === undefined) {
    return contract;
  }

  return moveContract({ context, contract, governs: maintained.governs });
}

/**
 * Asks the contract's keeper to maintain it when its code moved or a clause changed, which may rewrite its checks and
 * notes. A `governs` it proposes is emitted as a `set_governs` change and kept for the rest of the run. Every clause
 * whose entry no longer matches the check files is examined again, without sharpening, and the receipts kept. Returns
 * the contract as it is after that. Without a reason, a keeper or budget, the contract is kept as it is.
 */
export async function updateLoopContract({ context, contract }: UpdateLoopContractInput): Promise<Contract> {
  const reason = readReason({ contract });
  const ports = context.state.readPorts(context.ports);
  const keeper = readReadyKeeper({ name: contract.name, ports });

  if (Option.isNone(reason) || Option.isNone(keeper)) {
    return contract;
  }

  const { events, maintained, previousHashes } = await runLoopMaintain({ contract, keeper: keeper.value, ports, reason: reason.value });
  const moved = moveMaintained({ context, contract, maintained });
  const again = await runRewrittenExam({ contract: moved, events: [], ports, previousHashes });

  return keepExamEvents({ context, contract: moved, events: [...events, ...again] });
}
