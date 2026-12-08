/** Writes pull-request Markdown output to `GITHUB_STEP_SUMMARY` and `TENET_COMMENT_FILE`. */
import { appendFile, writeFile } from 'node:fs/promises';
import { Effect, Option, Result } from 'effect';
import { renderPullRequest, type Report, type SourceLines } from '../../report/index.mts';
import type { GitHubEnvironment } from '../environment/index.mts';
import { buildFailure } from '../failure/index.mts';

/** Input of `publishPullRequest`. */
type PublishPullRequestInput = Readonly<{
  github: GitHubEnvironment;
  report: Report;
  sources: SourceLines;
}>;

type WriteFileResultInput = Readonly<{
  markdown: string;
  mode: 'append' | 'write';
  path: string;
}>;

type WriteConfiguredFilesInput = Readonly<{
  github: GitHubEnvironment;
  markdown: string;
}>;

type WriteFailureInfo = Readonly<{ error: unknown; path: string }>;
type FormatErrorInput = Readonly<{ error: unknown }>;

function formatError({ error }: FormatErrorInput): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  return JSON.stringify(error);
}

async function writePullRequestFile({
  markdown,
  mode,
  path,
}: WriteFileResultInput): Promise<Option.Option<WriteFailureInfo>> {
  const operation = Effect.tryPromise(async () => {
    if (mode === 'append') {
      await appendFile(path, markdown, 'utf-8');

      return;
    }

    await writeFile(path, markdown, 'utf-8');
  });

  const wrapped = Effect.result(operation);
  const settled = await Effect.runPromise(wrapped);

  if (Result.isFailure(settled)) {
    return Option.some({ error: settled.failure, path });
  }

  return Option.none();
}

async function writeConfiguredFiles({
  github,
  markdown,
}: WriteConfiguredFilesInput): Promise<Option.Option<WriteFailureInfo>> {
  if (Option.isSome(github.stepSummary)) {
    const failedSummary = await writePullRequestFile({ markdown, mode: 'append', path: github.stepSummary.value });

    if (Option.isSome(failedSummary)) {
      return failedSummary;
    }
  }

  if (Option.isSome(github.commentFile)) {
    return await writePullRequestFile({ markdown, mode: 'write', path: github.commentFile.value });
  }

  return Option.none();
}

/** Appends PR Markdown to `GITHUB_STEP_SUMMARY` and writes `TENET_COMMENT_FILE` when configured. */
export async function publishPullRequest({
  github,
  report,
  sources,
}: PublishPullRequestInput): Promise<Report> {
  if (Option.isNone(github.stepSummary) && Option.isNone(github.commentFile)) {
    return report;
  }

  const markdown = renderPullRequest({ report, sources });
  const failed = await writeConfiguredFiles({ github, markdown });

  if (Option.isNone(failed)) {
    return report;
  }

  const detail = formatError({ error: failed.value.error });
  const message = `Tenet could not write ${failed.value.path}: ${detail}`;

  const problem = buildFailure({
    code: 'pull_request',
    help: "Check that the file's folder exists and can be written.",
    message,
  });

  return { ...report, failure: problem };
}
