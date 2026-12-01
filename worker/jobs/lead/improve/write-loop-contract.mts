/** The draft step of an `improve` round. */
import { Option, Result } from 'effect';
import { composeContract, type KindPiece, type LoopPiece } from '../../../lead/index.mts';
import type { Contract, DraftClause } from '../../../protocol/index.mts';
import type { LoopContext } from './loop-context.mts';
import { updateLoopContract } from './update-loop-contract.mts';

/** Input of `writeLoopContract`. */
type WriteLoopContractInput = { readonly context: LoopContext; readonly piece: LoopPiece };

/** Input of `composeSurveyed`. */
type ComposeSurveyedInput = { readonly context: LoopContext; readonly surveyed: KindPiece };

/** Drafts the contract of a surveyed piece with the run's contracts in view, and appoints its keeper. */
async function composeSurveyed({ context, surveyed }: ComposeSurveyedInput): Promise<Result.Result<Contract, string>> {
  const { files, home, lead, state } = context;
  const required = Option.none<DraftClause>();
  const piece = { files: surveyed.files, imports: surveyed.imports, kind: Option.some(surveyed.kind), path: surveyed.path };
  const contracts = state.listContracts();
  const outcome = await composeContract({ ...lead, contracts, drafted: [], files, home, piece, required });

  if ('failed' in outcome) {
    return Result.fail(outcome.failed.message);
  }

  state.saveContract(outcome.composed.contract);

  return Result.succeed(outcome.composed.contract);
}

/**
 * A piece with a contract keeps its newest version, which its keeper maintains first when its code moved or a clause
 * changed. A piece with none gets a contract drafted from its source and the contracts it imports, which emits its
 * `create` change, and a keeper.
 */
export async function writeLoopContract({ context, piece }: WriteLoopContractInput): Promise<Result.Result<Contract, string>> {
  if (Option.isSome(piece.contract)) {
    const kept = context.state.readContract(piece.contract.value);
    const maintained = await updateLoopContract({ context, contract: kept });

    return Result.succeed(maintained);
  }

  const surveyed = context.order.find((one) => one.path === piece.path);

  if (surveyed === undefined) {
    const message = `the survey sorted no piece at ${JSON.stringify(piece.path)}`;

    return Result.fail(message);
  }

  return await composeSurveyed({ context, surveyed });
}
