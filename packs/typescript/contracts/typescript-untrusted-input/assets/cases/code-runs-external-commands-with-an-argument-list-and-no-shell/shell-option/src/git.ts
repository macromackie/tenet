import { spawn } from 'node:child_process';

export function archive(name: string): void {
  spawn('tar', ['-czf', `${name}.tgz`, name], { shell: true });
}
