/** The problems of a submitted set of cases that can be found without touching the project. */

import { posix } from 'node:path';
import { type Contract, isGoverned } from '../protocol/index.mts';
import type { SubmittedCase } from './cases-submission.mts';

/** Input of `listCaseProblems`. */
type ListCaseProblemsInput = { readonly cases: readonly SubmittedCase[]; readonly contract: Contract };

type ListCaseProblemsOfInput = { readonly case: SubmittedCase; readonly contract: Contract; readonly governedPaths: ReadonlySet<string> };

type ListNameProblemsInput = { readonly cases: readonly SubmittedCase[] };

/** The folder of contracts in every scope. Tenet owns it, so no case adds a file there. */
const CONTRACTS_FOLDER = '.contracts';

/** A sentence end followed by the start of another sentence. */
const SECOND_SENTENCE = /[.!?]\s+\p{Lu}/v;

/** What to add for each kind an exam needs and lacks. */
const MISSING_KINDS = [
  { advice: 'add a case that must hold: a good case, usually the code as it is with "edits": [], or a fix case', kinds: ['good', 'fix'] },
  { advice: 'add a bug case: a small, realistic mistake that breaks exactly this clause', kinds: ['bug'] },
  { advice: 'add a rewrite case: the same behavior written in another shape', kinds: ['rewrite'] },
] as const;

type IsOneSentenceInput = { readonly text: string };

type ListEditProblemsInput = ListCaseProblemsOfInput & { readonly label: string };

type ListAddProblemsInput = { readonly contract: Contract; readonly label: string; readonly path: string; readonly paths: ReadonlySet<string> };

function isOneSentence({ text }: IsOneSentenceInput): boolean {
  const trimmed = text.trim();

  return trimmed.endsWith('.') && !SECOND_SENTENCE.test(trimmed);
}

/**
 * The problems of an edit with an empty find, which adds a file: it must be new, under the scope, no contract file, and
 * at a path that a `governs` glob of the contract matches.
 */
function listAddProblems({ contract, label, path, paths }: ListAddProblemsInput): readonly string[] {
  const normal = posix.normalize(path);
  const fromScope = posix.relative(contract.scope, normal);
  const names = path.split('/');
  const isOutside = posix.isAbsolute(path) || fromScope.startsWith('..') || fromScope === '';
  const isOwned = names.includes(CONTRACTS_FOLDER);
  const isUngoverned = !isOutside && !isOwned && !isGoverned({ governs: contract.governs, path: fromScope });
  const globs = JSON.stringify(contract.governs);

  const checked = [
    { isFound: paths.has(path), problem: `${label}: ${path} already exists, so an empty find cannot add it; to change it, copy find text from it` },
    { isFound: isOutside, problem: `${label}: ${path} lies outside the scope ${contract.scope}; add a file only under the scope` },
    { isFound: isOwned, problem: `${label}: ${path} lies in a ${CONTRACTS_FOLDER} folder, which Tenet owns; add only code` },
    { isFound: isUngoverned, problem: `${label}: ${path} matches no governs glob of the contract (${globs}); add a file only at a path that a governs glob matches` },
  ];

  return checked.filter((one) => one.isFound).map((one) => one.problem);
}

/** The problems of each edit. A file an earlier edit of the case added may be edited like a governed file. */
function listEditProblems({ case: exam, contract, governedPaths, label }: ListEditProblemsInput): readonly string[] {
  const paths = new Set(governedPaths);

  return exam.edits.flatMap((edit) => {
    const problems: string[] = [];

    if (edit.find.length === 0) {
      const added = listAddProblems({ contract, label, path: edit.path, paths });

      problems.push(...added);
      paths.add(edit.path);
    } else if (!paths.has(edit.path)) {
      problems.push(`${label}: ${edit.path} is not a governed file; edit only the files listed as governed, or add a new file with an empty find`);
    }

    if (edit.find === edit.replace) {
      problems.push(`${label}: an edit of ${edit.path} replaces its find text with the same text`);
    }

    return problems;
  });
}

function listCaseProblemsOf({ case: exam, contract, governedPaths }: ListCaseProblemsOfInput): readonly string[] {
  const label = `case "${exam.name}"`;
  const problems: string[] = [];

  if (!isOneSentence({ text: exam.why })) {
    problems.push(`${label}: why must be one sentence that ends with a full stop`);
  }

  if (exam.kind === 'rewrite' && exam.edits.length === 0) {
    problems.push(`${label}: a rewrite needs at least one edit, because the code as it is shows no new shape`);
  }

  const edits = listEditProblems({ case: exam, contract, governedPaths, label });

  return [...problems, ...edits];
}

function listNameProblems({ cases }: ListNameProblemsInput): readonly string[] {
  const seenNames = new Set<string>();
  const repeatedNames = new Set<string>();

  for (const { name } of cases) {
    if (seenNames.has(name)) {
      repeatedNames.add(name);
    }

    seenNames.add(name);
  }

  return [...repeatedNames].map((name) => `case name "${name}" is used more than once; give every case its own name`);
}

/** Input of `listKindProblems`: the submitted cases, as for `listNameProblems`. */
type ListKindProblemsInput = ListNameProblemsInput;

function listKindProblems({ cases }: ListKindProblemsInput): readonly string[] {
  const submitted = cases.map((exam) => exam.kind);
  const kinds = new Set(submitted);
  const missing = MISSING_KINDS.filter((needed) => !needed.kinds.some((kind) => kinds.has(kind)));

  return missing.map((needed) => needed.advice);
}

/**
 * Lists every problem of the submitted cases that needs no project: repeated names, a `why` that is not one
 * sentence, a rewrite with no edit, an edit outside the governed files or one that changes nothing, an added file that
 * exists, lies outside the scope or in a contract folder or matches no `governs` glob, and a needed kind that is
 * missing. An empty list means the cases may be inspected.
 */
export function listCaseProblems({ cases, contract }: ListCaseProblemsInput): readonly string[] {
  const governedPaths = new Set(contract.governed);
  const perCase = cases.flatMap((exam) => listCaseProblemsOf({ case: exam, contract, governedPaths }));
  const names = listNameProblems({ cases });
  const kinds = listKindProblems({ cases });

  return [...names, ...perCase, ...kinds];
}
