/** Writes parser usage failure to stderr and, with `--json`, one `tenet.report/1` document to stdout. */
import { Effect } from 'effect';
import { findProjectRoot } from '../../contracts/index.mts';
import { EXIT_FAILED, renderJson } from '../../report/index.mts';
import { buildFailure, buildFailureReport } from '../failure/index.mts';
import type { CliStreams } from '../output.mts';

/** Input of `writeUsageError`. */
type WriteUsageErrorInput = Readonly<{
  cwd: string;
  hasCwdError: boolean;
  message: string;
  streams: CliStreams;
  useJson: boolean;
}>;

type ResolveRootInput = Readonly<{ cwd: string; hasCwdError: boolean }>;
type WriteQuietlyInput = Readonly<{ text: string; writer: CliStreams['out'] }>;

async function writeQuietly({ text, writer }: WriteQuietlyInput): Promise<void> {
  const attempt = Effect.try(() => writer.write(text));
  const settled = Effect.result(attempt);

  await Effect.runPromise(settled);
}

async function resolveRoot({ cwd, hasCwdError }: ResolveRootInput): Promise<string> {
  if (hasCwdError) {
    return '.';
  }

  return await findProjectRoot({ start: cwd });
}

/** Writes parser usage failure to stderr and, with `--json`, one `tenet.report/1` document to stdout. */
export async function writeUsageError({
  cwd,
  hasCwdError,
  message,
  streams,
  useJson,
}: WriteUsageErrorInput): Promise<number> {
  await writeQuietly({ text: message, writer: streams.error });

  if (useJson) {
    const root = await resolveRoot({ cwd, hasCwdError });
    const firstLine = (message.split(/\r?\n/v)[0] ?? '').replace(/^error: /v, '');

    const failure = buildFailure({
      code: 'usage',
      help: 'Run tenet --help to see every command and flag.',
      message: firstLine,
    });

    const report = buildFailureReport({ failure, root, verb: 'home' });
    const rendered = renderJson({ report });

    await writeQuietly({ text: rendered, writer: streams.out });
  }

  return EXIT_FAILED;
}
