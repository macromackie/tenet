/** Emits a `Report` to stdout (JSON or terminal) and any Tenet failure to stderr. */
import { Effect, Result } from 'effect';
import { renderJson, renderTerminal, type Report, type SourceLines } from '../../report/index.mts';
import type { Environment } from '../environment/index.mts';
import type { CliStreams } from '../output.mts';
import { buildTerminal } from './build-terminal.mts';

/** Outcome of writing the report to standard output and standard error. */
type EmitStatus = 'failed' | 'written';

/** Input of `emitReport`. */
type EmitReportInput = Readonly<{
  environment: Environment;
  report: Report;
  sources: SourceLines;
  streams: CliStreams;
  useJson: boolean;
}>;

type FormatUnknownErrorInput = Readonly<{ error: unknown }>;
type WriteSafeInput = Readonly<{ text: string; writer: CliStreams['out'] }>;
type HandleEmitFailureInput = Readonly<{ error: unknown; streams: CliStreams }>;

type FormatStdoutInput = Readonly<{
  environment: Environment;
  report: Report;
  sources: SourceLines;
  terminals: CliStreams['terminals'];
  useJson: boolean;
}>;

function formatUnknownError({ error }: FormatUnknownErrorInput): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  return JSON.stringify(error);
}

function isBrokenPipe({ error }: FormatUnknownErrorInput): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  return 'code' in error && error.code === 'EPIPE';
}

async function writeSafe({ text, writer }: WriteSafeInput): Promise<Result.Result<void, unknown>> {
  const attempt = Effect.try(() => writer.write(text));
  const settled = Effect.result(attempt);

  return await Effect.runPromise(settled);
}

function formatStdoutReport({ environment, report, sources, terminals, useJson }: FormatStdoutInput): string {
  if (useJson) {
    return renderJson({ report });
  }

  if (report.failure !== undefined) {
    return '';
  }

  const terminal = buildTerminal({ environment, isTerminal: terminals.isStdoutTerminal, width: terminals.width });

  return renderTerminal({ report, sources, terminal });
}

async function reportWriteFailure({ error, streams }: HandleEmitFailureInput): Promise<EmitStatus> {
  if (!isBrokenPipe({ error })) {
    const detail = formatUnknownError({ error });

    await writeSafe({ text: `error  Tenet could not write the report: ${detail}\n`, writer: streams.error });
  }

  return 'failed';
}

async function writeFailureToStderr({ environment, report, sources, streams }: EmitReportInput): Promise<EmitStatus> {
  if (report.failure === undefined) {
    return 'written';
  }

  const { terminals } = streams;
  const errorTerminal = buildTerminal({ environment, isTerminal: terminals.isStderrTerminal, width: terminals.width });
  const rendered = renderTerminal({ report, sources, terminal: errorTerminal });
  const writtenError = await writeSafe({ text: rendered, writer: streams.error });

  if (Result.isFailure(writtenError)) {
    return await reportWriteFailure({ error: writtenError.failure, streams });
  }

  return 'written';
}

/** Writes the report to stdout and any failure to stderr. */
export async function emitReport(input: EmitReportInput): Promise<EmitStatus> {
  const stderrStatus = await writeFailureToStderr(input);

  if (stderrStatus === 'failed') {
    return 'failed';
  }

  const text = formatStdoutReport({
    environment: input.environment,
    report: input.report,
    sources: input.sources,
    terminals: input.streams.terminals,
    useJson: input.useJson,
  });

  if (text.length === 0) {
    return 'written';
  }

  const writtenOut = await writeSafe({ text, writer: input.streams.out });

  if (Result.isFailure(writtenOut)) {
    return await reportWriteFailure({ error: writtenOut.failure, streams: input.streams });
  }

  return 'written';
}
