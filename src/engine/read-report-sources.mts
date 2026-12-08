/** Reading source snippet files referenced by a report's findings and document problems. */
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Result } from 'effect';
import { settle } from '../cases/index.mts';
import { createMapSources, type Report, type SourceLines } from '../report/index.mts';

/** Largest file read for a diagnostic snippet (1 MiB). */
const MAX_SOURCE_BYTES = 1_048_576;

/** Concurrency limit for reading snippet files. */
const READ_CONCURRENCY = 8;

/** Input of `readReportSources`. */
type ReadReportSourcesInput = Readonly<{ report: Report; root: string }>;

type ReportOnlyInput = Readonly<{ report: Report }>;
type PathCheckInput = Readonly<{ path: string }>;
type ReadOneSourceInput = Readonly<{ path: string; root: string }>;
type ReadOutcome = Readonly<{ path: string; text?: string }>;

function isSafeRelativePath({ path }: PathCheckInput): boolean {
  if (path.length === 0 || path.startsWith('/')) {
    return false;
  }

  return path.split('/').every((segment) => segment !== '..');
}

function readDocumentPaths({ report }: ReportOnlyInput): readonly string[] {
  const document = report.failure?.document;

  if (document === undefined) {
    return [];
  }

  return [document.path];
}

function listReferencedPaths({ report }: ReportOnlyInput): readonly string[] {
  const findingPaths = report.contracts.flatMap((contract) =>
    contract.clauses.flatMap((clause) => clause.findings.map((finding) => finding.path)),
  );

  const documentPaths = readDocumentPaths({ report });
  const safePaths = [...findingPaths, ...documentPaths].filter((path) => isSafeRelativePath({ path }));
  const uniquePaths = new Set(safePaths);

  return [...uniquePaths];
}

async function readOneSource({ path, root }: ReadOneSourceInput): Promise<ReadOutcome> {
  const disk = join(root, path);

  async function inspectSize(): Promise<number> {
    const info = await stat(disk);

    return info.size;
  }

  const sized = await settle({ run: inspectSize });

  if (Result.isFailure(sized) || sized.success > MAX_SOURCE_BYTES) {
    return { path };
  }

  async function readText(): Promise<string> {
    return await readFile(disk, 'utf-8');
  }

  const text = await settle({ run: readText });

  if (Result.isFailure(text)) {
    return { path };
  }

  return { path, text: text.success };
}

/** Reads all snippet source files referenced by `report` under `root`. */
export async function readReportSources({ report, root }: ReadReportSourcesInput): Promise<SourceLines> {
  const paths = listReferencedPaths({ report });

  const work = Effect.forEach(paths, (path) => Effect.promise(async () => await readOneSource({ path, root })), {
    concurrency: READ_CONCURRENCY,
  });

  const outcomes = await Effect.runPromise(work);
  const files = new Map<string, string>();

  for (const outcome of outcomes) {
    if (outcome.text !== undefined) {
      files.set(outcome.path, outcome.text);
    }
  }

  return createMapSources({ files });
}
