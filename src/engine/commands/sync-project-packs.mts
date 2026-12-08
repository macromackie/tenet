/** Running embedded pack sync before `tenet scan` and converting its outcome into report changes or a failure report. */
import { join } from 'node:path';
import { Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { buildPrivatePath, CONTRACTS_DIRECTORY, listProjectFiles } from '../../contracts/index.mts';
import { PackSyncError, type PackSyncInput, syncPacks } from '../../pack-sync/index.mts';
import type { Change, Report } from '../../report/index.mts';
import { buildEmptyReport, type ProjectContext } from '../context/index.mts';
import { buildDocumentFailure, buildFailure, buildPackFailure, DEFAULT_DOCUMENT_HELP } from '../failure/index.mts';
import { buildSyncChanges } from './build-sync-changes.mts';

/** Input of `syncProjectPacks`. */
type SyncProjectPacksInput = Readonly<{ context: ProjectContext }>;

type BuildSyncInput = Readonly<{ context: ProjectContext; files: readonly string[] }>;
type BuildErrorReportInput = Readonly<{ error: Error; root: string }>;

function buildSyncInput({ context, files }: BuildSyncInput): PackSyncInput {
  const { isPrivate, root, state } = context.project;

  if (!isPrivate) {
    return { files, isPrivate, root };
  }

  const privateBase = buildPrivatePath({ state });
  const privateRoot = join(privateBase, CONTRACTS_DIRECTORY);

  return { files, isPrivate, privateRoot, root };
}

function buildSyncErrorReport({ error, root }: BuildErrorReportInput): Report {
  const base = buildEmptyReport({ command: 'scan', root });

  if (error instanceof PackSyncError) {
    const packFailure = buildPackFailure({ problem: error.problem });

    return { ...base, failure: packFailure };
  }

  const docFailure = buildFailure({ code: 'document', help: DEFAULT_DOCUMENT_HELP, message: error.message });

  return { ...base, failure: docFailure };
}

async function runSyncForFiles({
  context,
  files,
}: BuildSyncInput): Promise<Result.Result<readonly Change[], Report>> {
  const syncInput = buildSyncInput({ context, files });

  async function executeSync(): Promise<Awaited<ReturnType<typeof syncPacks>>> {
    return await syncPacks(syncInput);
  }

  const synced = await settle({ run: executeSync });

  if (Result.isFailure(synced)) {
    const errorReport = buildSyncErrorReport({ error: synced.failure, root: context.project.root });

    return Result.fail(errorReport);
  }

  const changes = buildSyncChanges({ project: context.project, sync: synced.success });

  return Result.succeed(changes);
}

/** Runs embedded pack sync for `context` and converts its file changes into report `Change[]`, or a failure `Report`. */
export async function syncProjectPacks({ context }: SyncProjectPacksInput): Promise<Result.Result<readonly Change[], Report>> {
  const { root, state } = context.project;
  const listed = await listProjectFiles({ root, statePath: state.path });

  if (Result.isFailure(listed)) {
    const base = buildEmptyReport({ command: 'scan', root });
    const docFailure = buildDocumentFailure({ problem: listed.failure });

    return Result.fail({ ...base, failure: docFailure });
  }

  return await runSyncForFiles({ context, files: listed.success });
}
