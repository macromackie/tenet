/** Writing `assets/questions.json` of a contract folder (removing the file when the list is empty). */
import type { Result } from 'effect';
import type { ContractProblem } from '../../vocabulary/index.mts';
import { QUESTIONS_FILE } from '../constants.mts';
import { buildAssetFile, removeAssetFile, renderSortedJson, writeAssetText } from '../json/index.mts';
import type { QuestionsFile } from '../types.mts';

/** Input of `writeQuestions`. */
type WriteQuestionsInput = Readonly<{
  directory: string;
  questions: QuestionsFile;
  root: string;
}>;

/** Writes `assets/questions.json`. An empty question list removes the file. */
export async function writeQuestions({
  directory,
  questions,
  root,
}: WriteQuestionsInput): Promise<Result.Result<void, ContractProblem>> {
  const file = buildAssetFile({ directory, relative: QUESTIONS_FILE, root });

  if (questions.questions.length === 0) {
    return await removeAssetFile({ file });
  }

  const text = renderSortedJson({ value: questions });

  return await writeAssetText({ file, text });
}
