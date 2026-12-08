/** Recording a `question` event into `assets/questions.json` and marking it raised in the fold. */
import { Option, Result } from 'effect';
import { addQuestion, deriveQuestionId } from '../../contracts/index.mts';
import { buildDocumentFailure } from '../failure/index.mts';
import type { FoldHandle, QuestionEvent } from './types.mts';

/** Input of `recordQuestionEvent`. */
type RecordQuestionEventInput = Readonly<{ asked: QuestionEvent; fold: FoldHandle }>;

/** Stores a `question` event in `assets/questions.json` and records that this run raised it. */
export async function recordQuestionEvent({ asked, fold }: RecordQuestionEventInput): Promise<void> {
  const directory = fold.findDirectory({ name: asked.contract });

  if (Option.isNone(directory)) {
    return;
  }

  const stored = await addQuestion({
    directory: directory.value,
    question: asked.question,
    root: fold.context.project.root,
  });

  if (Result.isFailure(stored)) {
    const failure = buildDocumentFailure({ problem: stored.failure });

    fold.fail({ failure });

    return;
  }

  const id = deriveQuestionId({
    clause: asked.question.clause ?? '',
    kind: asked.question.kind,
    text: asked.question.text,
  });

  fold.markRaisedQuestion({ contract: asked.contract, id });
}
