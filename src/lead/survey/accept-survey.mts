/** Checks what a survey job submits against the files of its batch. */

import { Schema } from 'effect';
import { Kind } from '../../protocol/index.mts';
import { acceptDecoded, listIf, rejectProblems } from './job/index.mts';
import { type PathIndex, resolvePath } from './paths/index.mts';
import type { Batch, SubmittedPiece, SurveySubmission } from './types.mts';

/** Input of `acceptSurvey`. `index` covers every project file, so imports outside the batch resolve. */
type AcceptSurveyInput = { readonly batch: Batch; readonly index: PathIndex; readonly value: unknown };

type ReadCoverProblemsInput = { readonly answer: SurveySubmission; readonly batch: Batch };
type ReadKindProblemsInput = { readonly batch: Batch; readonly piece: SubmittedPiece };
type ReadImportProblemsInput = { readonly index: PathIndex; readonly piece: SubmittedPiece };
type IsFolderPieceInput = ReadKindProblemsInput;
type ReadGapProblemsInput = ReadCoverProblemsInput & { readonly counts: ReadonlyMap<string, readonly string[]>; readonly named: readonly string[] };

const MIN_SPLIT = 2;
const KINDS = ['boundary', 'function', 'machine', 'package'] as const;
const STRING = { type: 'string' } as const;
const STRINGS = { items: STRING, type: 'array' } as const;

const SPLIT_PART = {
  additionalProperties: false,
  properties: { kind: { enum: KINDS, type: 'string' }, path: STRING },
  required: ['kind', 'path'],
  type: 'object',
} as const;

const PIECE = {
  additionalProperties: false,
  properties: {
    imports: { ...STRINGS, description: 'Project paths of the files or folders this piece uses from the project.' },
    kind: { enum: [...KINDS, 'mixed'], type: 'string' },
    path: { description: 'A file of this job, or the folder itself when the message allows it.', type: 'string' },
    reason: { description: 'Why this kind, when it is not obvious. Required for mixed.', type: 'string' },
    split: { description: 'For mixed only: two or more new paths, each with one kind.', items: SPLIT_PART, type: 'array' },
  },
  required: ['imports', 'kind', 'path', 'reason', 'split'],
  type: 'object',
} as const;

/** The JSON Schema of the survey submit tool. */
export const SURVEY_PARAMETERS = {
  additionalProperties: false,
  properties: {
    not_code: { ...STRINGS, description: 'Files of this job that hold no code.' },
    pieces: { items: PIECE, type: 'array' },
  },
  required: ['not_code', 'pieces'],
  type: 'object',
} as const satisfies Readonly<Record<string, unknown>>;

const SplitPart = Schema.Struct({ kind: Kind, path: Schema.String });
const MixedKind = Schema.Literal('mixed');
const PieceKinds = Schema.Union([Kind, MixedKind]);
const StringList = Schema.Array(Schema.String);
const SplitParts = Schema.Array(SplitPart);

const SubmittedPieceEntry = Schema.Struct({
  imports: StringList,
  kind: PieceKinds,
  path: Schema.String,
  reason: Schema.String,
  split: SplitParts,
});

const SubmittedPieces = Schema.Array(SubmittedPieceEntry);

const SurveyAnswer = Schema.Struct({
  not_code: StringList,
  pieces: SubmittedPieces,
});

const decodeAnswer = Schema.decodeUnknownResult(SurveyAnswer, { onExcessProperty: 'error' });

function isFolderPiece({ batch, piece }: IsFolderPieceInput): boolean {
  return batch.isWhole && batch.folder !== '' && piece.path === batch.folder;
}

/** A folder piece stands alone. Without one, every file of the batch is a piece or not code. */
function readGapProblems({ answer, batch, counts, named }: ReadGapProblemsInput): readonly string[] {
  const hasFolder = answer.pieces.some((piece) => isFolderPiece({ batch, piece }));

  if (hasFolder) {
    const crowded = named.length > 1;

    return listIf({ isProblem: crowded, problem: `the folder ${batch.folder} covers all its files, so submit it as the only entry` });
  }

  return batch.files.filter((path) => !counts.has(path)).map((path) => `${path} is missing: make it a piece or list it in not_code`);
}

/** Every path is named once, and is a file of the batch or the folder itself when the batch holds the whole folder. */
function readCoverProblems({ answer, batch }: ReadCoverProblemsInput): readonly string[] {
  const named = [...answer.pieces.map((piece) => piece.path), ...answer.not_code];
  const counts = Map.groupBy(named, (path) => path);
  const allowedPaths = new Set(batch.files);
  const folderPieces = answer.pieces.filter((piece) => isFolderPiece({ batch, piece }));
  const folderNames = folderPieces.map((piece) => piece.path);
  const folderPaths = new Set(folderNames);
  const repeated = [...counts].filter(([, list]) => list.length > 1).map(([path]) => `${path} is listed more than once`);
  const outside = named.filter((path) => !allowedPaths.has(path) && !folderPaths.has(path)).map((path) => `${path} is not a file of this job`);
  const gaps = readGapProblems({ answer, batch, counts, named });

  return [...repeated, ...outside, ...gaps];
}

/** A mixed piece has a reason and a split of two or more parts, no other piece has a split, and a package is a folder. */
function readKindProblems({ batch, piece }: ReadKindProblemsInput): readonly string[] {
  const { kind, path, reason, split } = piece;
  const isMixed = kind === 'mixed';
  const isBlank = reason.trim() === '';
  const isFolder = isFolderPiece({ batch, piece });

  return [
    ...listIf({ isProblem: isMixed && split.length < MIN_SPLIT, problem: `${path} is mixed, so split it into two or more parts` }),
    ...listIf({ isProblem: isMixed && isBlank, problem: `${path} is mixed, so say in reason what it mixes` }),
    ...listIf({ isProblem: !isMixed && split.length > 0, problem: `${path} is ${kind}, so its split must be empty` }),
    ...listIf({ isProblem: kind === 'package' && !isFolder, problem: `${path} is a file, and only a folder can be a package` }),
  ];
}

function readImportProblems({ index, piece }: ReadImportProblemsInput): readonly string[] {
  return piece.imports
    .filter((path) => resolvePath({ index, path }).length === 0)
    .map((path) => `${piece.path} imports ${path}, which is no file or folder of the project: name its project path, or leave out code from outside the project`);
}

/** Decodes the submission, checks it, and returns it. Throws `SubmissionRejected` naming every problem. */
export function acceptSurvey({ batch, index, value }: AcceptSurveyInput): SurveySubmission {
  const decoded = decodeAnswer(value);
  const answer = acceptDecoded({ decoded });
  const cover = readCoverProblems({ answer, batch });
  const kinds = answer.pieces.flatMap((piece) => readKindProblems({ batch, piece }));
  const imports = answer.pieces.flatMap((piece) => readImportProblems({ index, piece }));

  rejectProblems({ problems: [...cover, ...kinds, ...imports] });

  return answer;
}
