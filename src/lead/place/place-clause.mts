/** Places the clause a person requires: in an existing contract, in a new one, in notes, or in a question. */

import { Option } from 'effect';
import { type Contract, deriveClauseId, type Kind } from '../../protocol/index.mts';
import { checkSentence, type DraftPiece, MAX_LISTED_NAMES } from '../draft/index.mts';
import { type AcceptInput, buildPathIndex, CONTRACTS_FOLDER, type LeadJobOutcome, type LeadPorts, listIf, resolvePath, runLeadJob } from '../survey/index.mts';
import { acceptPlace, PLACE_PARAMETERS } from './accept-place.mts';
import { applyPlacement } from './apply-placement.mts';
import type { PlaceClauseInput, Placed, PlaceSubmission } from './types.mts';

type CheckRequestInput = Pick<PlaceClauseInput, 'contracts' | 'path' | 'sentence'>;
type ReadPathPieceInput = { readonly files: readonly string[]; readonly path: string };
type RankContractsInput = { readonly contracts: readonly Contract[]; readonly files: readonly string[] };
type CountGovernedInput = { readonly contract: Contract; readonly files: ReadonlySet<string> };

type BuildPlaceMessageInput = {
  readonly contracts: readonly Contract[];
  readonly piece: Option.Option<DraftPiece>;
  readonly sentence: string;
};

type ShowContractInput = { readonly contract: Contract };
type ReadPathLinesInput = Pick<BuildPlaceMessageInput, 'piece'>;
type SplitShownInput = { readonly ranked: readonly Contract[] };
type Split = { readonly listed: readonly Contract[]; readonly shown: readonly string[] };

type DecidePlacementInput = {
  readonly contracts: readonly Contract[];
  readonly piece: Option.Option<DraftPiece>;
  readonly ports: LeadPorts;
  readonly sentence: string;
};

const NOWHERE = 'no contract exists and no path was given, so nothing can hold the clause: give a path';
const MAX_SHOWN_CONTRACT_BYTES = 49_152;
const MAX_LISTED_FILES = 40;
const TRAILING_SLASHES = /\/+$/v;
const LEADING_DOT_SLASH = /^(?:\.\/)+/v;
const NO_PATH = 'No path was given, so new is not possible.';
const NO_CONTRACTS = 'There are no contracts yet.';
const ROOT_NAME = '(the project root)';
const SUBMIT_DESCRIPTION = 'Submit where the required sentence goes.';

const PLACE_INSTRUCTIONS = `A person runs tenet require with one sentence, for Tenet. You decide where that \
sentence goes. You never change its words: the lead writes it exactly as given, as a stated clause.

Choose one action:
- add: the sentence is a rule about code an existing contract governs. Pick the contract whose governs and subject fit \
best. If the sentence contradicts derived or observed clauses of that contract, list their ids in contradicts. No \
clause is dropped or changed: a person is asked about each one you list.
- new: no existing contract fits, and the person gave a path. The lead then drafts a new contract for that path that \
starts with the sentence.
- scope: the sentence is an exception, not a rule: it says where or when another rule does not apply, such as \
"packages/legacy is exempt from strict types until the importer is split". Pick the contract whose rule it limits. The \
sentence goes in that contract's notes under Scope instead of becoming a clause.
- conflict: the sentence contradicts a stated clause or a pack clause of the best contract. Put that clause's id in \
clause. A person then decides, because the lead never changes a stated or pack clause.

Rules:
- contradicts may only name derived or observed clauses, and only for add. Leave it empty unless a clause truly \
contradicts the sentence: a clause about something else is never listed.
- A disagreement with a derived or observed clause is no conflict: choose add and list that clause in contradicts.
- contract is empty for new, and names an existing contract for every other action.
- clause is empty unless the action is conflict.
- reason is one line saying why.

Call submit with your decision. If submit returns an error, fix exactly what it names and call submit again.`;

/**
 * A path that names a folder is a folder piece of the files under it, without contract files. A path that names one
 * file, even without its extension, is a piece of that file. The piece has no kind yet and no imports, and may hold
 * no file when the path names nothing in the project.
 */
function readPathPiece({ files, path }: ReadPathPieceInput): DraftPiece {
  const index = buildPathIndex({ files });
  const normal = path.replace(LEADING_DOT_SLASH, '').replace(TRAILING_SLASHES, '');
  const matched = resolvePath({ index, path: normal });
  const code = matched.filter((file) => !file.split('/').includes(CONTRACTS_FOLDER));
  const kind = Option.none<Kind>();
  const only = code.at(0);

  if (!index.folders.has(normal) && code.length === 1 && only !== undefined) {
    return { files: code, imports: [], kind, path: only };
  }

  return { files: code, imports: [], kind, path: normal };
}

function countGoverned({ contract, files }: CountGovernedInput): number {
  return contract.governed.filter((path) => files.has(path)).length;
}

/** Contracts that govern more files of the path come first, and ties keep name order. */
function rankContracts({ contracts, files }: RankContractsInput): readonly Contract[] {
  const namedFiles = new Set(files);
  const counted = contracts.map((contract) => ({ contract, count: countGoverned({ contract, files: namedFiles }) }));

  // oxlint-disable-next-line max-params -- Array sorting hands its comparator two entries. Names sort in code unit order, then a stable sort by count.
  const byName = counted.toSorted((left, right) => Number(left.contract.name > right.contract.name) - Number(left.contract.name < right.contract.name));

  // oxlint-disable-next-line max-params -- Array sorting hands its comparator two entries. Names sort in code unit order, then a stable sort by count.
  const sorted = byName.toSorted((left, right) => right.count - left.count);

  return sorted.map((entry) => entry.contract);
}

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
function buildPlaceMessage({ contracts, piece, sentence }: BuildPlaceMessageInput): string {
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

/** The job is named after the sentence's id, so the same request names the same job in every run. */
async function decidePlacement({ contracts, piece, ports, sentence }: DecidePlacementInput): Promise<LeadJobOutcome<PlaceSubmission>> {
  const message = buildPlaceMessage({ contracts, piece, sentence });
  const job = `place-${deriveClauseId({ sentence })}`;

  // Checks a decision against the contracts and the path.
  function accept({ value }: AcceptInput): PlaceSubmission {
    return acceptPlace({ contracts, piece, sentence, value });
  }

  return await runLeadJob({ accept, description: SUBMIT_DESCRIPTION, instructions: PLACE_INSTRUCTIONS, job, message, parameters: PLACE_PARAMETERS, ports });
}

/** The problems that keep any model from being asked. */
function checkRequest({ contracts, path, sentence }: CheckRequestInput): readonly string[] {
  const format = checkSentence({ label: 'the required sentence', sentence });
  const isNowhere = contracts.length === 0 && Option.isNone(path);

  return [...format, ...listIf({ isProblem: isNowhere, problem: NOWHERE })];
}

/**
 * Decides in one agent job where the sentence goes, and keeps it byte for byte as a stated clause by `by` on `on`.
 * Emits `add_clause` and a question per contradicted clause for an existing contract, `create` for a new one, or a `question` when the
 * sentence contradicts a stated or pack clause. An exception returns a `## Scope` notes line and emits nothing.
 */
export async function placeClause(input: PlaceClauseInput): Promise<Placed> {
  const { contracts, files, path, sentence } = input;
  const problems = checkRequest(input);

  if (problems.length > 0) {
    return { costUsd: 0, placed: 'invalid', problems };
  }

  const piece = Option.map(path, (named) => readPathPiece({ files, path: named }));
  const outcome = await decidePlacement({ contracts, piece, ports: input, sentence });

  if ('failed' in outcome) {
    return { costUsd: outcome.costUsd, failed: outcome.failed, placed: 'failed' };
  }

  return await applyPlacement({ answer: outcome.accepted, costUsd: outcome.costUsd, piece, request: input });
}
