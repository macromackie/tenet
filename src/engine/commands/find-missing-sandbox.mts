/** Checking PATH for a supported sandbox executable without spawning any process. */
import { stat } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import { env, platform } from 'node:process';
import { Effect, Result } from 'effect';
import { settle } from '../../cases/index.mts';

const PATH_CONCURRENCY = 4;

type FileOnPathInput = Readonly<{ folders: readonly string[]; name: string }>;
type FoldersInput = Readonly<{ folders: readonly string[] }>;

async function isFileOnPath({ folders, name }: FileOnPathInput): Promise<boolean> {
  const work = Effect.forEach(
    folders,
    (folder) =>
      Effect.promise(async () => {
        const candidate = join(folder, name);

        async function isFileEntry(): Promise<boolean> {
          const info = await stat(candidate);

          return info.isFile();
        }

        const settled = await settle({ run: isFileEntry });

        return Result.isSuccess(settled) && settled.success;
      }),
    { concurrency: PATH_CONCURRENCY },
  );

  const found = await Effect.runPromise(work);

  return found.includes(true);
}

async function hasSandboxTool({ folders }: FoldersInput): Promise<boolean> {
  if (platform === 'darwin') {
    return await isFileOnPath({ folders, name: 'sandbox-exec' });
  }

  const hasBwrap = await isFileOnPath({ folders, name: 'bwrap' });

  if (hasBwrap) {
    return true;
  }

  return await isFileOnPath({ folders, name: 'docker' });
}

/** Returns a notice when no supported sandbox executable is on PATH, or an empty list when one is present. */
export async function findMissingSandboxNotices(): Promise<readonly string[]> {
  const rawPath = env['PATH'] ?? '';
  const folders = rawPath.split(delimiter).filter((folder) => folder.length > 0);
  const available = await hasSandboxTool({ folders });

  if (available) {
    return [];
  }

  return ['No sandbox tool is on PATH, and checks need one. Install bubblewrap 0.7 or later, or Docker.'];
}
