import { stdin } from 'node:process';

/**
 * Calls `onEnd` when standard input closes.
 * @type {(onEnd: () => void) => void}
 */
export function waitForEnd(onEnd) {
  stdin.on('end', onEnd);
  stdin.resume();
}
