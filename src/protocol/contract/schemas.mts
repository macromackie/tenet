/** Schemas of a parsed contract, an edit to one, and a question about one. */
import { Schema } from 'effect';
import { allowNull, allowOmitted, Clause, DraftClause, Kind, NullableText, OptionalInt, OptionalText, Receipt, Source, Texts } from '../clause/index.mts';

const NullableKind = allowNull(Kind);
const NullableReceipt = allowNull(Receipt);

/** A parsed contract as the CLI sends it. Paths are relative to the project root. */
export const Contract = Schema.Struct({
  clauses: Schema.Array(Clause),
  description: Schema.String,
  dir: Schema.String,
  document: Schema.String,
  governed: Texts,
  governs: Texts,
  kind: NullableKind,
  name: Schema.String,
  notes: NullableText,
  pack: NullableText,
  receipt: NullableReceipt,
  scope: Schema.String,
  title: Schema.String,
});

/** A parsed contract as the CLI sends it. Paths are relative to the project root. */
export type Contract = typeof Contract.Type;

const Created = Schema.Struct({
  clauses: Schema.Array(DraftClause),
  description: Schema.String,
  dir: Schema.String,
  governs: Texts,
  intro: OptionalText,
  kind: allowOmitted(Kind),
  name: Schema.String,
  title: Schema.String,
});

const ClauseId = Schema.Struct({ id: Schema.String });
const Replaced = Schema.Struct({ id: Schema.String, sentence: Schema.String, source: Source });
const Governs = Schema.Struct({ governs: Texts });

/** One edit to a `CONTRACT.md` for the CLI to apply. */
export const ContractChange = Schema.Union([
  Schema.Struct({ add_clause: DraftClause }),
  Schema.Struct({ create: Created }),
  Schema.Struct({ drop_clause: ClauseId }),
  Schema.Struct({ replace_clause: Replaced }),
  Schema.Struct({ set_governs: Governs }),
]);

/** One edit to a `CONTRACT.md` for the CLI to apply. */
export type ContractChange = typeof ContractChange.Type;

const DropEffect = Schema.Struct({ do: Schema.Literal('drop') });
const FixEffect = Schema.Struct({ do: Schema.Literal('fix') });
const NoteEffect = Schema.Struct({ do: Schema.Literal('note'), text: Schema.String });
const StateEffect = Schema.Struct({ do: Schema.Literal('state'), sentence: Schema.String });

/** What a person may choose for a question. */
export const QuestionEffect = Schema.Union([DropEffect, FixEffect, NoteEffect, StateEffect]);

/** What a person may choose for a question. */
export type QuestionEffect = typeof QuestionEffect.Type;

const QuestionKind = Schema.Literals([
  'behavior_change',
  'disagreement',
  'failing_derived',
  'new_clause',
  'pack_update',
  'split',
  'unclear_bug',
]);

const QuestionOption = Schema.Struct({ effect: QuestionEffect, key: Schema.String, label: Schema.String });

/** One entry of `assets/questions.json`. */
export const Question = Schema.Struct({
  asked_by: Schema.Literals(['examiner', 'keeper', 'lead']),
  clause: OptionalText,
  detail: OptionalText,
  id: Schema.String,
  kind: QuestionKind,
  line: OptionalInt,
  options: Schema.Array(QuestionOption),
  path: OptionalText,
  text: Schema.String,
});

/** One entry of `assets/questions.json`. */
export type Question = typeof Question.Type;
