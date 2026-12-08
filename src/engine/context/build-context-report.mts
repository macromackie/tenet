/** Building a starting report for a ready project context, carrying any malformed-contract problems. */
import { Option } from 'effect';
import type { Command, Report } from '../../report/index.mts';
import { buildDocumentFailure, renderProblemLine } from '../failure/index.mts';
import { buildEmptyReport } from './build-empty-report.mts';
import type { ProjectContext } from './types.mts';

/** Input of `buildContextReport`. */
type BuildContextReportInput = Readonly<{ command: Command; context: ProjectContext }>;

type ReadPacksInput = Readonly<{ context: ProjectContext }>;

function readConfiguredPacks({ context }: ReadPacksInput): readonly string[] {
  if (Option.isNone(context.config.pack)) {
    return [];
  }

  return Option.getOrElse(context.config.pack.value.uses, () => []);
}

/** Builds a starting report for `command` on `context`, carrying malformed-contract problems as failure + notices. */
export function buildContextReport({ command, context }: BuildContextReportInput): Report {
  const base = buildEmptyReport({ command, root: context.project.root });
  const packs = readConfiguredPacks({ context });
  const [firstProblem, ...restProblems] = context.loaded.problems;
  const notices = restProblems.map((problem) => renderProblemLine({ problem }));
  const project = { ...base.project, contracts: context.loaded.contracts.length, packs: [...packs] };

  if (firstProblem === undefined) {
    return { ...base, notices, project };
  }

  const failure = buildDocumentFailure({ problem: firstProblem });

  return { ...base, failure, notices, project };
}
