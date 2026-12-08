/** Reading `assets/questions.json` of a contract folder. */
import { type Option, type Result, Schema } from 'effect';
import type { ContractProblem } from '../../vocabulary/index.mts';
import { QUESTIONS_FILE } from '../constants.mts';
import { buildAssetFile, readAssetJson } from '../json/index.mts';
import { QuestionsFile } from '../types.mts';

/** Input of `readQuestions`. */
type ReadQuestionsInput = Readonly<{ directory: string; root: string }>;

const decodeQuestions = Schema.decodeUnknownResult(QuestionsFile, { errors: 'all', onExcessProperty: 'error' });

/** Reads `assets/questions.json`, returning `Option.none()` when absent or a located `ContractProblem` when invalid. */
export async function readQuestions({
  directory,
  root,
}: ReadQuestionsInput): Promise<Result.Result<Option.Option<QuestionsFile>, ContractProblem>> {
  const file = buildAssetFile({ directory, relative: QUESTIONS_FILE, root });

  function decodeValue(value: unknown): Result.Result<QuestionsFile, Schema.SchemaError> {
    return decodeQuestions(value);
  }

  return await readAssetJson({ decode: decodeValue, file });
}
