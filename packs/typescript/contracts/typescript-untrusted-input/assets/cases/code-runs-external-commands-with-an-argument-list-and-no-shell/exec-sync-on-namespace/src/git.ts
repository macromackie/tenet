import * as childProcess from 'node:child_process';

export function currentBranch(): string {
  return childProcess.execSync('git rev-parse --abbrev-ref HEAD').toString();
}
