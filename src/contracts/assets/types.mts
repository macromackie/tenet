/** Shared types and schemas for contract assets (`questions.json`, notes, folder operations). */
import { type Option, Schema } from 'effect';
import { Question } from '../vocabulary/index.mts';

/** A file under a contract's `assets/` folder: its path on disk and its path as shown in problems. */
export type AssetFile = Readonly<{
  disk: string;
  shown: string;
}>;

/** Whether a write or removal changed the file on disk. */
export type FileChange = 'changed' | 'unchanged';

const QuestionsList = Schema.Array(Question);
const QuestionsSchemaVersion = Schema.Literal('tenet.questions/1');

/** `assets/questions.json`: the open questions of a contract. */
export const QuestionsFile = Schema.Struct({
  questions: QuestionsList,
  schema: QuestionsSchemaVersion,
});

/** `assets/questions.json`: the open questions of a contract. */
export type QuestionsFile = typeof QuestionsFile.Type;

/** Who answered a question, and on which `YYYY-MM-DD` date. */
export type Answerer = Readonly<{
  by: string;
  on: string;
}>;

/** What answering a question changed: the affected clause id and updated `CONTRACT.md` text when modified. */
export type Answered = Readonly<{
  clause: Option.Option<string>;
  document: Option.Option<string>;
}>;
