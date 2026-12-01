import { execFile, spawn } from 'node:child_process';

export function listBranches(directory: string): void {
  execFile('git', ['branch', '--list'], { cwd: directory }, () => {});
}

export function follow(file: string): void {
  spawn('tail', ['-f', file], { stdio: 'inherit' });
}
