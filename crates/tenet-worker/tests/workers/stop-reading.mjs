import { stdin } from 'node:process';

/** Stops reading standard input, so the process can end. */
export function stopReading() {
  stdin.destroy();
}
