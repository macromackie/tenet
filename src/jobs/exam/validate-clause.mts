/** Screening one clause's exam cases once inside a traced `validate` span. */
import { Option, Result } from 'effect';
import { hashBytes, hashCases, readContractPath } from '../../cases/index.mts';
import { type Examined, validateExam } from '../../gate/index.mts';
import type { CasesFile } from '../../protocol/index.mts';
import { runTraced } from '../trace/index.mts';
import type { ClauseWork, ScreenedClause } from './types.mts';

/** Input of `validateClause`. */
type ValidateClauseInput = { readonly cases: CasesFile; readonly work: ClauseWork };

type ReadCasesHashInput = { readonly work: ClauseWork };

async function readCasesHash({ work }: ReadCasesHashInput): Promise<string> {
  const assets = readContractPath({ contract: work.contract, path: 'assets', root: work.ports.root });
  const hashed = await hashCases({ assets, clause: work.clause.id });

  return Option.getOrThrow(hashed);
}

/**
 * Validates the clause's cases once before any sharpen or exam round, running the fixed suite on rewrite cases when
 * configured. Returns the refusal `Examined` on stale cases, missing kinds, or identical models.
 */
export async function validateClause({ cases, work }: ValidateClauseInput): Promise<Result.Result<ScreenedClause, Examined>> {
  const { clause, contract, gate, ports } = work;

  async function runValidate(): Promise<Result.Result<ScreenedClause, Examined>> {
    const casesHash = await readCasesHash({ work });
    const bytes = Buffer.from(clause.sentence, 'utf-8');
    const sentence = hashBytes({ bytes });
    const suites = Option.map(gate.runSuite, (runSuite) => ({ runSuite }));
    const suite = Option.getOrElse(suites, () => ({}));
    const screened = await validateExam({ cases, contract, inspectCase: gate.inspectCase, models: ports.settings.models, root: ports.root, sentence, ...suite });

    return Result.map(screened, (accepted) => ({ casesHash, screened: accepted, sentence }));
  }

  return await runTraced({
    attributes: { cases: cases.cases.length, clause: clause.id, contract: contract.name },
    name: 'validate',
    run: runValidate,
  });
}
