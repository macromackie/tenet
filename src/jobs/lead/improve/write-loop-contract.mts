/** Drafting or maintaining one piece's contract inside a traced `draft` span. */
import { Option, Result } from 'effect';
import { composeContract, type KindPiece, type LoopPiece } from '../../../lead/index.mts';
import type { Contract, DraftClause } from '../../../protocol/index.mts';
import { runTraced } from '../../trace/index.mts';
import type { LoopContext } from './loop-context.mts';
import { updateLoopContract } from './update-loop-contract.mts';

type ComposeSurveyedInput = { readonly context: LoopContext; readonly surveyed: KindPiece };
type WriteLoopContractInput = { readonly context: LoopContext; readonly piece: LoopPiece };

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

async function writeOrMaintain({ context, piece }: WriteLoopContractInput): Promise<Result.Result<Contract, string>> {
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

/** Keeps and maintains an existing contract, or drafts one for a surveyed piece with no contract. */
export async function writeLoopContract(input: WriteLoopContractInput): Promise<Result.Result<Contract, string>> {
  async function runDraft(): Promise<Result.Result<Contract, string>> {
    return await writeOrMaintain(input);
  }

  return await runTraced({
    attributes: { piece: input.piece.path },
    name: 'draft',
    run: runDraft,
  });
}
