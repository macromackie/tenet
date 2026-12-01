import { spawn } from 'node:child_process';

// process.env is read in src/config/env.ts only.
export function run(command: string, env: Record<string, string>) {
  const options = { env, label: 'process.env' };

  return spawn(command, { env: options.env });
}
