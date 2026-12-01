import { exec as run } from 'node:child_process';
import { promisify } from 'node:util';

export const runCommand = promisify(run);
