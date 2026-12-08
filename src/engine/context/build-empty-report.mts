/** Building an empty `tenet.report/1` report for a command and project root. */
import { basename } from 'node:path';
import { type Command, createReport, type Report } from '../../report/index.mts';

/** Input of `buildEmptyReport`. */
type BuildEmptyReportInput = Readonly<{ command: Command; root: string }>;

/** Creates an empty `Report` for `command` and `root`. */
export function buildEmptyReport({ command, root }: BuildEmptyReportInput): Report {
  const name = basename(root);

  return createReport({ command, project: { contracts: 0, name, packs: [], root } });
}
