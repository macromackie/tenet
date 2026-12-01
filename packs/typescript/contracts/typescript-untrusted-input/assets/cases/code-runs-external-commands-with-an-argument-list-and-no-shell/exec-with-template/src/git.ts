import { exec } from 'node:child_process';

export function listFiles(directory: string): void {
  exec(`ls -l ${directory}`, () => {});
}
