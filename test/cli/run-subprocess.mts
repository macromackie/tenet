/** Spawns a child process and collects its UTF-8 stdout, stderr, and exit code via Effect. */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { Effect } from 'effect';

const NON_NUMERIC_EXIT = -1;

/** Input of `runSubprocess`. */
type RunSubprocessInput = Readonly<{
  args: readonly string[];
  command: string;
  cwd: string;
  env: Readonly<Record<string, string>>;
}>;

/** Captured output and numeric exit code of a completed subprocess. */
type SubprocessOutput = Readonly<{ code: number; stderr: string; stdout: string }>;

async function collectStream(stream: AsyncIterable<Uint8Array>): Promise<string> {
  const chunks: Buffer[] = [];

  for await (const chunk of stream) {
    const piece = Buffer.from(chunk);

    chunks.push(piece);
  }

  return Buffer.concat(chunks).toString('utf-8');
}

function readCloseCode(raw: number | null): number {
  if (typeof raw === 'number') {
    return raw;
  }

  return NON_NUMERIC_EXIT;
}

async function waitForClose(child: ReturnType<typeof spawn>): Promise<void> {
  await once(child, 'close');
}

/** Spawns `command` with `args`, waits for exit and streams to drain, and returns stdout, stderr, and exit code. */
export async function runSubprocess({ args, command, cwd, env: childEnv }: RunSubprocessInput): Promise<SubprocessOutput> {
  const child = spawn(command, args, { cwd, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  const stdoutEffect = Effect.promise(async () => await collectStream(child.stdout));
  const stderrEffect = Effect.promise(async () => await collectStream(child.stderr));
  const closeEffect = Effect.promise(async () => await waitForClose(child));
  const combined = Effect.all([stdoutEffect, stderrEffect, closeEffect], { concurrency: 'unbounded' });
  const [stdout, stderr] = await Effect.runPromise(combined);

  return { code: readCloseCode(child.exitCode), stderr, stdout };
}
