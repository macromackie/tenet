/** Writing updated `CONTRACT.md`, `assets/notes.md`, and `assets/questions.json` for an answered question. */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Option, Result } from 'effect';
import { settle } from '../../../cases/index.mts';
import { CONTRACT_FILE } from '../../document/index.mts';
import { buildIoProblem, type ContractProblem } from '../../vocabulary/index.mts';
import { writeNotes } from '../notes/index.mts';
import type { QuestionsFile } from '../types.mts';
import { writeQuestions } from './write-questions.mts';

/** Input of `writeAnswerFiles`. */
type WriteAnswerFilesInput = Readonly<{
  directory: string;
  document: Option.Option<string>;
  notes: string;
  remaining: QuestionsFile;
  root: string;
}>;

type WriteDocumentInput = Readonly<{ document: string; documentPath: string; root: string }>;

async function writeUpdatedDocument({
  document,
  documentPath,
  root,
}: WriteDocumentInput): Promise<Result.Result<void, ContractProblem>> {
  const disk = join(root, documentPath);

  async function saveDoc(): Promise<void> {
    await writeFile(disk, document, 'utf-8');
  }

  const written = await settle({ run: saveDoc });

  if (Result.isFailure(written)) {
    const problem = buildIoProblem({ error: written.failure, path: documentPath });

    return Result.fail(problem);
  }

  return Result.void;
}

/** Writes the updated document (when changed), notes, and remaining open questions to disk. */
export async function writeAnswerFiles({
  directory,
  document,
  notes,
  remaining,
  root,
}: WriteAnswerFilesInput): Promise<Result.Result<void, ContractProblem>> {
  if (Option.isSome(document)) {
    const documentPath = `${directory}/${CONTRACT_FILE}`;
    const docWritten = await writeUpdatedDocument({ document: document.value, documentPath, root });

    if (Result.isFailure(docWritten)) {
      return Result.fail(docWritten.failure);
    }
  }

  const wroteNotes = await writeNotes({ directory, root, text: notes });

  if (Result.isFailure(wroteNotes)) {
    return Result.fail(wroteNotes.failure);
  }

  return await writeQuestions({ directory, questions: remaining, root });
}
