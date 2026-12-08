/** Picks the files a survey sorts, and the exempt pieces it reports without asking a model. */

import { Option } from 'effect';
import { type Contract, isExempt } from '../../protocol/index.mts';
import { CONTRACTS_FOLDER } from './constants.mts';
import type { Exemption, Piece } from './types.mts';

/** Input of `selectCandidates`. */
type SelectCandidatesInput = {
  readonly contracts: readonly Contract[];
  readonly exempt: readonly Exemption[];
  readonly files: readonly string[];
  readonly paths: readonly string[];
};

/** The files to survey, and one exempt piece for each exempt folder or file. */
type Candidates = { readonly exempted: readonly Piece[]; readonly surveyed: readonly string[] };

type IsNamedInput = { readonly path: string; readonly paths: readonly string[] };

type BuildExemptPiecesInput = { readonly exemption: Exemption; readonly files: readonly string[] };

type IsOpenInput = IsNamedInput & { readonly governedFiles: ReadonlySet<string> };

const FOLDER_SUFFIX = '/**';
const GLOB_CHARACTERS = /[*?\[\]\{\}!]/v;
const TRAILING_SLASHES = /\/+$/v;

/** Paths that name the whole project. */
const WHOLE_PROJECT_PATHS: ReadonlySet<string> = new Set(['', '.']);

function isNamed({ path, paths }: IsNamedInput): boolean {
  const named = paths.map((entry) => entry.replace(TRAILING_SLASHES, ''));
  const isWhole = named.length === 0 || named.some((entry) => WHOLE_PROJECT_PATHS.has(entry));

  return isWhole || named.some((entry) => path === entry || path.startsWith(`${entry}/`));
}

/** A named file that is no contract file and that no project contract governs. */
function isOpen({ governedFiles, path, paths }: IsOpenInput): boolean {
  const parts = path.split('/');

  return isNamed({ path, paths }) && !parts.includes(CONTRACTS_FOLDER) && !governedFiles.has(path);
}

/** An exemption of a whole folder is one piece. Any other exemption is one piece for each file it matches. */
function buildExemptPieces({ exemption, files }: BuildExemptPiecesInput): readonly Piece[] {
  const exempt = [exemption.path];
  const matched = files.filter((path) => isExempt({ exempt, path }));
  const folder = exemption.path.slice(0, -FOLDER_SUFFIX.length);
  const reason = Option.some(exemption.reason);
  const isFolder = exemption.path.endsWith(FOLDER_SUFFIX) && !GLOB_CHARACTERS.test(folder) && folder !== '';

  if (matched.length === 0) {
    return [];
  }

  if (isFolder) {
    return [{ files: matched, imports: [], kind: 'exempt', path: folder, reason, split: [] }];
  }

  return matched.map((path) => ({ files: [path], imports: [], kind: 'exempt', path, reason, split: [] }));
}

/**
 * Keeps the files the person named. Drops files under a `.contracts` folder and files a project contract governs,
 * since that code keeps its contract. A pack contract never covers a file: it says how the language is written, not
 * what the code does. Turns exempt files into exempt pieces.
 */
export function selectCandidates({ contracts, exempt, files, paths }: SelectCandidatesInput): Candidates {
  const own = contracts.filter((contract) => contract.pack === null);
  const governed = own.flatMap((contract) => contract.governed);
  const governedFiles = new Set(governed);
  const open = files.filter((path) => isOpen({ governedFiles, path, paths }));
  const exempted = exempt.flatMap((exemption) => buildExemptPieces({ exemption, files: open }));
  const exemptPaths = exempted.flatMap((piece) => piece.files);
  const exemptFiles = new Set(exemptPaths);
  const surveyed = open.filter((path) => !exemptFiles.has(path));

  return { exempted, surveyed };
}
