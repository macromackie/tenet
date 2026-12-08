/** Builds the message of one draft job: the piece's own source and the contracts of what it imports. */

import { Option } from 'effect';
import type { Contract, DraftClause } from '../../protocol/index.mts';
import { type ShownFile, showFile } from '../survey/index.mts';
import { MAX_LISTED_NAMES } from './constants.mts';
import type { ImportContracts } from './read-import-contracts.mts';
import type { DraftPiece } from './types.mts';

/** Input of `buildDraftMessage`. `shown` holds the piece's own files, and `takenNames` every name in use. */
type BuildDraftMessageInput = {
  readonly imported: ImportContracts;
  readonly piece: DraftPiece;
  readonly required: Option.Option<DraftClause>;
  readonly scope: string;
  readonly shown: readonly ShownFile[];
  readonly takenNames: readonly string[];
};

type ReadPieceLinesInput = Pick<BuildDraftMessageInput, 'piece' | 'scope'>;

type ShowContractInput = { readonly contract: Contract };

type ReadRequiredLinesInput = Pick<BuildDraftMessageInput, 'required'>;

type ReadImportedLinesInput = Pick<BuildDraftMessageInput, 'imported'>;

const UNSORTED = 'Kind: not sorted yet. Choose function, machine, boundary or package.';
const ROOT_NAME = '(the project root)';
const NO_IMPORTS = 'This piece imports no piece that has a contract.';

/** Input of `readGovernsHint`: the piece and its scope, as for `readPieceLines`. */
type ReadGovernsHintInput = ReadPieceLinesInput;

/** The glob that covers exactly the piece, relative to the scope. */
function readGovernsHint({ piece, scope }: ReadGovernsHintInput): string {
  const cut = scope.length + Number(scope !== '');
  const relative = piece.path.slice(cut);
  const isFile = piece.files.length === 1 && piece.files.at(0) === piece.path;

  if (isFile) {
    return relative;
  }

  return `${relative}/**`;
}

function readPieceLines({ piece, scope }: ReadPieceLinesInput): readonly string[] {
  const kind = Option.map(piece.kind, (sorted) => `Kind: ${sorted}, as the survey sorted it.`);
  const kindLine = Option.getOrElse(kind, () => UNSORTED);
  const named = Option.liftPredicate(scope, (text) => text !== '');
  const scopeName = Option.getOrElse(named, () => ROOT_NAME);
  const hint = readGovernsHint({ piece, scope });

  return [`Piece: ${piece.path}`, kindLine, `Scope: ${scopeName}. governs is relative to it, and for this piece is: ${hint}`];
}

function readRequiredLines({ required }: ReadRequiredLinesInput): readonly string[] {
  return Option.toArray(required).map(
    (clause) => `A person requires this clause. It is added exactly as written, as stated: ${clause.sentence}
Do not repeat it, and write no clause that contradicts it.`,
  );
}

function showContract({ contract }: ShowContractInput): string {
  return `----- contract ${contract.name} -----\n${contract.document}\n----- end of contract ${contract.name} -----`;
}

function readImportedLines({ imported }: ReadImportedLinesInput): readonly string[] {
  const shown = imported.shown.map((contract) => showContract({ contract }));
  const more = imported.more.map((name) => `Not shown for lack of room: the contract ${name}.`);

  if (shown.length === 0 && more.length === 0) {
    return [NO_IMPORTS];
  }

  return [...shown, ...more];
}

/** The message names the piece, its kind and scope, the taken names, the imported contracts and the piece's source. */
export function buildDraftMessage(input: BuildDraftMessageInput): string {
  const names = input.takenNames.slice(0, MAX_LISTED_NAMES).join(', ');
  const files = input.shown.map((file) => showFile({ file }));
  const pieceLines = readPieceLines(input);
  const requiredLines = readRequiredLines(input);
  const importedLines = readImportedLines(input);

  return [
    ...pieceLines,
    `Taken contract names: ${names}`,
    ...requiredLines,
    '',
    '## Contracts of the pieces this piece imports (their source is not shown)',
    '',
    ...importedLines,
    '',
    '## Source of this piece',
    '',
    ...files,
  ].join('\n');
}
