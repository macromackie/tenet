import { spawn } from 'node:child_process';
import { once } from 'node:events';

/** Input of a host tool run in a test: the program and its arguments. */
export type RunToolInput = Readonly<{ commandArguments: readonly string[]; file: string }>;

/** How a host tool ended: its exit code as Node reports it, and its standard output. */
export type ToolRun = Readonly<{ code: unknown; stdout: string }>;

/** Run a host tool, outside the sandbox, and return its standard output and exit code. */
export async function runTool({ commandArguments, file }: RunToolInput): Promise<ToolRun> {
  const child = spawn(file, commandArguments, { stdio: ['ignore', 'pipe', 'ignore'] });
  const chunks: string[] = [];

  child.stdout.setEncoding('utf-8');

  for await (const chunk of child.stdout) {
    const text = String(chunk);

    chunks.push(text);
  }

  const values: readonly unknown[] = await once(child, 'close');
  const [code] = values;

  return { code, stdout: chunks.join('') };
}
