import { stdout } from 'node:process';

/**
 * Writes one event line.
 * @type {(event: object) => void}
 */
export function emit(event) {
  stdout.write(`${JSON.stringify(event)}\n`);
}
