import { stdin } from 'node:process';

/**
 * Reads the first line of standard input, then calls `onRequest` once with that line.
 * @type {(onRequest: (request: { line: string }) => void) => void}
 */
export function readRequest(onRequest) {
  let buffered = '';

  /** @type {(chunk: string) => void} */
  function onData(chunk) {
    buffered += chunk;
    const end = buffered.indexOf('\n');

    if (end !== -1) {
      stdin.off('data', onData);
      stdin.pause();

      onRequest({ line: buffered.slice(0, end) });
    }
  }

  stdin.setEncoding('utf-8');
  stdin.on('data', onData);
}
