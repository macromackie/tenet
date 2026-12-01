/** Builds the message of a place job: the required sentence, the path, and the contracts that could hold it. */

import { Option } from 'effect';
import type { Contract } from '../../protocol/index.mts';
import { type DraftPiece, MAX_LISTED_NAMES } from '../draft/index.mts';
import { listIf } from '../survey/index.mts';
import { MAX_LISTED_FILES, MAX_SHOWN_CONTRACT_BYTES } from './constants.mts';
import { rankContracts } from './rank-contracts.mts';

/** Input of `buildPlaceMessage`. `piece` is what the path names, when a path was given. */
type BuildPlaceMessageInput = {
  readonly contracts: readonly Contract[];
  readonly piece: Option.Option<DraftPiece>;
  readonly sentence: string;
};

type ShowContractInput = { readonly contract: Contract };

type ReadPathLinesInput = Pick<BuildPlaceMessageInput, 'piece'>;

type SplitShownInput = { readonly ranked: readonly Contract[] };

type Split = { readonly listed: readonly Contract[]; readonly shown: readonly string[] };

const NO_PATH = 'No path was given, so new is not possible.';
const NO_CONTRACTS = 'There are no contracts yet.';
const ROOT_NAME = '(the project root)';

/** A contract with its governs and every clause's id and source, then its document. */
function showContract({ contract }: ShowContractInput): string {
  const clauses = contract.clauses.map((clause) => `- ${clause.id} (${clause.source.type}): ${clause.sentence}`);
  const named = Option.liftPredicate(contract.scope, (text) => text !== '');
  const scope = Option.getOrElse(named, () => ROOT_NAME);
  const governs = contract.governs.join(', ');

  return [
    `----- contract ${contract.name} -----`,
    `Scope: ${scope}. governs: ${governs}`,
    'Clauses:',
    ...clauses,
    '',
    contract.document,
    `----- end of contract ${contract.name} -----`,
  ].join('\n');
}

function readPathLines({ piece }: ReadPathLinesInput): readonly string[] {
  if (Option.isNone(piece)) {
    return [NO_PATH];
  }

  const { files, path } = piece.value;
  const listed = files.slice(0, MAX_LISTED_FILES).map((file) => `- ${file}`);
  const more = files.length - listed.length;
  const count = String(more);
  const moreLines = listIf({ isProblem: more > 0, problem: `and ${count} more` });

  return [`Path: ${path}`, `Files under it: ${String(files.length)}`, ...listed, ...moreLines];
}

/** Shows contracts in rank order while they fit, and lists the rest by name. */
function splitShown({ ranked }: SplitShownInput): Split {
  const shown: string[] = [];
  let spent = 0;

  for (const contract of ranked) {
    const text = showContract({ contract });

    spent += text.length;

    if (spent > MAX_SHOWN_CONTRACT_BYTES) {
      break;
    }

    shown.push(text);
  }

  return { listed: ranked.slice(shown.length), shown };
}

/** The sentence, the path and its files, then contracts in full, the ones that govern the path first. */
export function buildPlaceMessage({ contracts, piece, sentence }: BuildPlaceMessageInput): string {
  const pieceFiles = Option.map(piece, (found) => found.files);
  const files = Option.getOrElse(pieceFiles, () => []);
  const ranked = rankContracts({ contracts, files });
  const { listed, shown } = splitShown({ ranked });
  const names = listed.slice(0, MAX_LISTED_NAMES).map((contract) => `- ${contract.name}: ${contract.description}`);
  const pathLines = readPathLines({ piece });
  const empty = listIf({ isProblem: contracts.length === 0, problem: NO_CONTRACTS });

  return [
    `Required sentence: ${sentence}`,
    ...pathLines,
    '',
    '## Contracts, the ones that govern files of the path first',
    '',
    ...empty,
    ...shown,
    ...names,
  ].join('\n');
}
