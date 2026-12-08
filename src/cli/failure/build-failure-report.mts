/** Builds a failure `Report` for a verb at a given project root. */
import { basename } from 'node:path';
import { createReport, type Failure, type Report } from '../../report/index.mts';
import type { Verb } from '../model/index.mts';

/** Input of `buildFailureReport`. */
type BuildFailureReportInput = Readonly<{
  failure: Failure;
  root: string;
  verb: Verb;
}>;

type ReadProjectNameInput = Readonly<{ root: string }>;

function readProjectName({ root }: ReadProjectNameInput): string {
  const folderName = basename(root);

  if (folderName.length > 0) {
    return folderName;
  }

  return root;
}

/** Builds a failure `Report` for `verb` at project `root`. */
export function buildFailureReport({ failure, root, verb }: BuildFailureReportInput): Report {
  const name = readProjectName({ root });

  const empty = createReport({
    command: verb,
    project: { contracts: 0, name, packs: [], root },
  });

  return { ...empty, failure };
}
