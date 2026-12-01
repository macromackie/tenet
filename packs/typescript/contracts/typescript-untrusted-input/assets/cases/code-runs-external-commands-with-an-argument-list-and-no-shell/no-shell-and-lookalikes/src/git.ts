import { execFile, spawnSync } from 'node:child_process';

const VERSION = /^git version (\d+)/u;

function exec(line: string): string | undefined {
  return VERSION.exec(line)?.[1];
}

export function gitMajor(): string | undefined {
  const { stdout } = spawnSync('git', ['--version'], { encoding: 'utf-8', shell: false });

  return exec(stdout);
}

export function status(directory: string): void {
  execFile('git', ['status'], { cwd: directory, shell: false }, () => {});
}
