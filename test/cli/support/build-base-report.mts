/** Builds an empty `Report` for tests with project `my-app`. */
import { type Command, createReport, type Report } from 'tenet/report';

/** Input of `buildBaseReport`. */
type BuildBaseReportInput = Readonly<{ command: Command }>;

/** Creates an empty `Report` of `command` for the test project `/nowhere/my-app`. */
export function buildBaseReport({ command }: BuildBaseReportInput): Report {
  return createReport({
    command,
    project: { contracts: 1, name: 'my-app', packs: [], root: '/nowhere/my-app' },
  });
}
