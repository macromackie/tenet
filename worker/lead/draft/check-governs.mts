/** Checks that a drafted contract's `governs` covers exactly its piece. */

import { isGoverned, listGovernsProblems } from '../../protocol/index.mts';
import { CONTRACTS_FOLDER, listIf } from '../survey/index.mts';
import { MAX_LISTED_PATHS } from './constants.mts';

/**
 * Input of `checkGoverns`. `files` is every project file and `pieceFiles` the piece's files, both relative to the
 * project root. `governs` is relative to `scope`.
 */
type CheckGovernsInput = {
  readonly files: readonly string[];
  readonly governs: readonly string[];
  readonly pieceFiles: readonly string[];
  readonly scope: string;
};

type ListCoverageProblemsInput = CheckGovernsInput;

type SelectScopeFilesInput = { readonly files: readonly string[]; readonly scope: string };

type ListPathsInput = { readonly paths: readonly string[] };

/** The files under the scope, relative to it. Contract files are never governed by a drafted glob. */
function selectScopeFiles({ files, scope }: SelectScopeFilesInput): readonly string[] {
  if (scope !== '') {
    const prefix = `${scope}/`;
    const inScope = files.filter((path) => path.startsWith(prefix));
    const relative = inScope.map((path) => path.slice(prefix.length));

    return selectScopeFiles({ files: relative, scope: '' });
  }

  return files.filter((path) => !path.split('/').includes(CONTRACTS_FOLDER));
}

function listPaths({ paths }: ListPathsInput): string {
  const shown = paths.slice(0, MAX_LISTED_PATHS).join(', ');
  const more = paths.length - MAX_LISTED_PATHS;

  if (more > 0) {
    return `${shown} and ${String(more)} more`;
  }

  return shown;
}

/** The problems of accepted globs: they match a file outside the piece or miss one of it. */
function listCoverageProblems({ files, governs, pieceFiles, scope }: ListCoverageProblemsInput): readonly string[] {
  const matched = selectScopeFiles({ files, scope }).filter((path) => isGoverned({ governs, path }));
  const expected = selectScopeFiles({ files: pieceFiles, scope });
  const expectedPaths = new Set(expected);
  const matchedPaths = new Set(matched);
  const wider = matched.filter((path) => !expectedPaths.has(path));
  const narrower = expected.filter((path) => !matchedPaths.has(path));
  const extra = listPaths({ paths: wider });
  const missing = listPaths({ paths: narrower });

  return [
    ...listIf({ isProblem: wider.length > 0, problem: `governs is wider than the piece: it also matches ${extra}` }),
    ...listIf({ isProblem: narrower.length > 0, problem: `governs leaves out files of the piece: ${missing}` }),
  ];
}

/**
 * Returns the reasons the engine would refuse the globs, or, when it accepts them, a problem when the globs match a
 * file outside the piece or miss one of it.
 */
export function checkGoverns({ files, governs, pieceFiles, scope }: CheckGovernsInput): readonly string[] {
  const forms = listGovernsProblems({ governs });

  if (forms.length > 0) {
    return forms;
  }

  return listCoverageProblems({ files, governs, pieceFiles, scope });
}
