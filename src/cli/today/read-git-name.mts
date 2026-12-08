/** Reads `git config user.name` in a working directory for signing answers and stated clauses. */
import { spawn } from 'node:child_process';
import { Effect, Option } from 'effect';

/** Input of `readGitName`. */
type ReadGitNameInput = Readonly<{ start: string }>;

type ParseGitOutputInput = Readonly<{ code: Option.Option<number>; text: string }>;

function parseGitNameOutput({ code, text }: ParseGitOutputInput): Option.Option<string> {
  if (Option.isNone(code) || code.value !== 0) {
    return Option.none();
  }

  const trimmed = text.trim();

  if (trimmed.length === 0) {
    return Option.none();
  }

  return Option.some(trimmed);
}

function readGitConfigEffect({ start }: ReadGitNameInput): Effect.Effect<Option.Option<string>> {
  return Effect.callback<Option.Option<string>>((resume) => {
    const processHandle = spawn('git', ['config', 'user.name'], {
      cwd: start,
      stdio: ['ignore', 'pipe', 'ignore'],
    });

    const parts: Buffer[] = [];

    processHandle.stdout.on('data', (chunk: Buffer) => {
      parts.push(chunk);
    });

    processHandle.once('close', (exitStatus) => {
      const text = Buffer.concat(parts).toString('utf-8');
      const code = Option.fromNullishOr(exitStatus);
      const result = parseGitNameOutput({ code, text });
      const settled = Effect.succeed(result);

      resume(settled);
    });

    processHandle.once('error', () => {
      const absent = Option.none<string>();
      const settled = Effect.succeed(absent);

      resume(settled);
    });

    return Effect.sync(() => {
      processHandle.kill();
    });
  });
}

/** Reads `git config user.name` in `start`, returning `Option.none()` when unavailable or empty. */
export async function readGitName({ start }: ReadGitNameInput): Promise<Option.Option<string>> {
  const effect = readGitConfigEffect({ start });

  return await Effect.runPromise(effect);
}
